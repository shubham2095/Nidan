/**
 * Everything that helps AI agents and crawlers understand the website without running JavaScript:
 * structured data (JSON-LD), plain-HTML fallback content, llms.txt, Markdown versions of pages, Link headers
 * and a small read-only MCP server (plus its server card).
 */
const env = require('../config/env');
const escapeHtml = require('../utils/escapeHtml');
const { stripHtml } = require('../utils/sanitize');
const publicContent = require('./publicContent.service');

const TTL_MS = 60 * 1000;
let cache = null;

const absolute = (pathOrUrl) => new URL(pathOrUrl, `${env.clientUrl}/`).href;
const decode = (text = '') => text.replace(/&(amp|lt|gt|quot|#39);/g, (m, n) => ({ amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" })[n]);
const plain = (html = '') => decode(stripHtml(html)).replace(/\s+/g, ' ').trim();

/** Settings, locations, services and doctors in one object, cached briefly. */
const siteData = async () => {
  if (cache && Date.now() - cache.at < TTL_MS) return cache.value;
  const [site, doctors] = await Promise.all([publicContent.getSite(), publicContent.listDoctors()]);
  const settings = site.settings || {};
  const value = {
    clinic: settings.clinic || {},
    social: settings.social || {},
    hero: settings.hero || {},
    about: settings.about || {},
    pages: settings.pages || {},
    locations: site.locations || [],
    services: site.services || [],
    doctors,
  };
  cache = { at: Date.now(), value };
  return value;
};

const pageIsOn = (data, page) => data.pages[page] !== false;
const telHref = (phone = '') => `tel:${phone.replace(/[^\d+]/g, '')}`;
const siteName = (data) => data.clinic.name || 'NIDAN Mother & Child Clinic';
const ownClinics = (data) => data.locations.filter((location) => location.isOwnClinic);
const addressLine = (location) => [location.address, location.city, location.state, location.postalCode].filter(Boolean).join(', ');

/* ---------- JSON-LD ---------- */

const jsonLd = (data) => {
  const { clinic, social } = data;
  const url = env.clientUrl;
  const clinics = ownClinics(data);
  const sameAs = Object.values(social).filter(Boolean);
  const address = (location) => ({
    '@type': 'PostalAddress',
    streetAddress: location.address,
    addressLocality: location.city,
    addressRegion: location.state,
    ...(location.postalCode && { postalCode: location.postalCode }),
    addressCountry: 'IN',
  });

  const business = {
    '@type': ['LocalBusiness', 'MedicalClinic'],
    '@id': `${url}/#organization`,
    name: siteName(data),
    url,
    logo: absolute('/images/nidan-logo.png'),
    image: data.hero.imageUrl ? absolute(data.hero.imageUrl) : absolute('/images/hero-clinic.webp'),
    description: clinic.tagline || data.hero.subheading || undefined,
    telephone: clinic.phonePrimary,
    email: clinic.email,
    ...(clinics[0] && { address: address(clinics[0]) }),
    ...(clinics.length && {
      location: clinics.map((location) => ({
        '@type': 'MedicalClinic',
        name: location.name,
        telephone: location.phone || clinic.phonePrimary,
        address: address(location),
        ...(location.mapUrl && { hasMap: location.mapUrl }),
      })),
    }),
    areaServed: 'Noida',
    medicalSpecialty: ['Obstetric', 'Gynecologic', 'Pediatric'],
    contactPoint: [{
      '@type': 'ContactPoint',
      contactType: 'customer service',
      telephone: clinic.phonePrimary,
      email: clinic.email,
      areaServed: 'IN',
      availableLanguage: ['English', 'Hindi'],
    }],
    ...(sameAs.length && { sameAs }),
  };

  const website = {
    '@type': 'WebSite',
    '@id': `${url}/#website`,
    url,
    name: siteName(data),
    inLanguage: 'en-IN',
    publisher: { '@id': business['@id'] },
  };

  const doctors = data.doctors.map((doctor) => ({
    '@type': 'Physician',
    name: doctor.name,
    url: absolute(`/doctors/${doctor.slug}`),
    jobTitle: doctor.designation,
    ...(doctor.photoUrl && { image: absolute(doctor.photoUrl) }),
    worksFor: { '@id': business['@id'] },
  }));

  return { '@context': 'https://schema.org', '@graph': [business, website, ...doctors] };
};

/* ---------- plain HTML for the first response ---------- */

/**
 * Real text inside <div id="root">, so tools that do not run JavaScript still see one <h1>, the main pages and the
 * contact details. React replaces it as soon as the site starts, so visitors never see it; it is also kept off screen.
 */
const fallbackHtml = (data, meta) => {
  const links = [
    ['/about-us', 'About us', 'about'],
    ['/doctors', 'Doctors', 'doctors'],
    ['/services', 'Services', 'services'],
    ['/gallery', 'Gallery', 'gallery'],
    ['/blog', 'Blog', 'blog'],
    ['/testimonials', 'Testimonials', 'testimonials'],
    ['/contact-us', 'Contact us', 'contact'],
    ['/privacy-policy', 'Privacy policy (legal)'],
  ].filter(([, , page]) => !page || pageIsOn(data, page));
  const { clinic } = data;

  return [
    '<div style="position:absolute;left:-9999px;top:auto;width:1px;height:1px;overflow:hidden">',
    `<header><h1>${escapeHtml(meta.h1 || siteName(data))}</h1>`,
    meta.description ? `<p>${escapeHtml(meta.description)}</p>` : '',
    `<nav aria-label="Main"><a href="/">Home</a> ${links.map(([to, label]) => `<a href="${to}">${escapeHtml(label)}</a>`).join(' ')}</nav></header>`,
    `<footer><p>${escapeHtml(siteName(data))}</p>`,
    clinic.phonePrimary ? `<p>Phone: <a href="${escapeHtml(telHref(clinic.phonePrimary))}">${escapeHtml(clinic.phonePrimary)}</a></p>` : '',
    clinic.email ? `<p>Email: <a href="mailto:${escapeHtml(clinic.email)}">${escapeHtml(clinic.email)}</a></p>` : '',
    '</footer></div>',
  ].join('');
};

/** Extra head and body content for a public page: { jsonLd, fallbackHtml }. Null when it cannot be prepared. */
const pageExtras = async (meta) => {
  try {
    const data = await siteData();
    return { jsonLd: jsonLd(data), fallbackHtml: fallbackHtml(data, meta) };
  } catch (error) {
    console.error('[agent] could not prepare structured data:', error.message);
    return null;
  }
};

/** RFC 8288 Link header for public pages. */
const linkHeader = (pathname) =>
  [
    '</llms.txt>; rel="describedby"; type="text/plain"',
    '</sitemap.xml>; rel="sitemap"; type="application/xml"',
    `<${pathname}>; rel="alternate"; type="text/markdown"`,
    '</.well-known/mcp/server-card.json>; rel="mcp-server-card"; type="application/json"',
  ].join(', ');

/* ---------- Markdown ---------- */

const contactLines = (data) => {
  const { clinic } = data;
  return [
    clinic.phonePrimary && `- Phone: ${clinic.phonePrimary}`,
    clinic.phoneSecondary && `- Phone (second line): ${clinic.phoneSecondary}`,
    clinic.whatsappNumber && `- WhatsApp: https://wa.me/${clinic.whatsappNumber}`,
    clinic.email && `- Email: ${clinic.email}`,
  ].filter(Boolean);
};

const locationLines = (data) => ownClinics(data).map((location) => `- **${location.name}**: ${addressLine(location)}${location.phone ? `, phone ${location.phone}` : ''}${location.mapUrl ? ` ([map](${location.mapUrl}))` : ''}`);
const serviceLines = (data) => data.services.map((service) => `- [${service.name}](${absolute(`/services/${service.slug}`)})`);
const doctorLines = (data) => data.doctors.map((doctor) => `- [${doctor.name}](${absolute(`/doctors/${doctor.slug}`)}): ${doctor.designation}${doctor.qualifications ? ` (${doctor.qualifications})` : ''}`);

/** The page as Markdown, for agents that send "Accept: text/markdown". */
const markdownFor = async (pathname, meta) => {
  const data = await siteData();
  const name = siteName(data);
  const out = [`# ${meta.h1 || name}`, ''];
  if (meta.description) out.push(meta.description, '');

  if (pathname === '/') {
    out.push(data.hero.subheading || '', '');
    out.push('## Services', ...serviceLines(data), '');
    out.push('## Doctors', ...doctorLines(data), '');
    out.push('## Clinics', ...locationLines(data), '');
    out.push('## Contact', ...contactLines(data), '');
    out.push('## Pages', `- [Book an appointment](${absolute('/book-appointment')})`, `- [About us](${absolute('/about-us')})`, `- [Contact us](${absolute('/contact-us')})`, `- [Privacy policy](${absolute('/privacy-policy')})`, '');
  } else if (pathname === '/about-us') {
    out.push(plain(data.about.body), '');
  } else if (pathname === '/doctors') {
    out.push(...doctorLines(data), '');
  } else if (pathname === '/services') {
    out.push(...serviceLines(data), '');
  } else if (pathname === '/contact-us') {
    out.push('## Contact', ...contactLines(data), '', '## Clinics', ...locationLines(data), '');
  }
  out.push(`Source: ${meta.url}`, `Site summary for agents: ${absolute('/llms.txt')}`, '');
  return out.join('\n');
};

/* ---------- llms.txt ---------- */

const llmsTxt = async () => {
  const data = await siteData();
  const pages = [
    ['/book-appointment', 'Book an appointment', 'Choose a doctor, clinic, date and time online'],
    ['/about-us', 'About us', 'The story of the clinic', 'about'],
    ['/doctors', 'Doctors', 'Our doctors and their timings', 'doctors'],
    ['/services', 'Services', 'Everything we treat', 'services'],
    ['/blog', 'Blog', 'Health articles from our doctors', 'blog'],
    ['/testimonials', 'Testimonials', 'What patients say', 'testimonials'],
    ['/contact-us', 'Contact us', 'Phone, WhatsApp, email and maps', 'contact'],
    ['/privacy-policy', 'Privacy policy', 'How personal information is handled'],
  ].filter(([, , , page]) => !page || pageIsOn(data, page));

  return [
    `# ${siteName(data)}`,
    '',
    `> ${data.clinic.tagline || 'Obstetric, gynaecology and paediatric care in Noida.'} ${data.hero.subheading || ''}`.trim(),
    '',
    '## Key pages',
    ...pages.map(([to, label, about]) => `- [${label}](${absolute(to)}): ${about}`),
    '',
    '## Services',
    ...serviceLines(data),
    '',
    '## Doctors',
    ...doctorLines(data),
    '',
    '## Clinics',
    ...locationLines(data),
    '',
    '## Contact',
    ...contactLines(data),
    '',
    '## For agents',
    `- Markdown: request any page with \`Accept: text/markdown\``,
    `- MCP server (read-only, no sign-in): ${absolute('/mcp')} (card: ${absolute('/.well-known/mcp/server-card.json')})`,
    `- Sitemap: ${absolute('/sitemap.xml')}`,
    '',
  ].join('\n');
};

/* ---------- MCP server ---------- */

const MCP_VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05'];
const SERVER_VERSION = '1.0.0';

const textResult = (value) => ({ content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }] });
const NO_INPUT = { type: 'object', properties: {}, additionalProperties: false };

const TOOLS = [
  {
    name: 'get_clinic_info',
    title: 'Clinic details',
    description: 'Name, tagline, phone numbers, WhatsApp and email of the clinic.',
    inputSchema: NO_INPUT,
    annotations: { readOnlyHint: true },
    run: async (data) => ({ name: siteName(data), tagline: data.clinic.tagline, phone: data.clinic.phonePrimary, secondPhone: data.clinic.phoneSecondary, whatsapp: data.clinic.whatsappNumber && `https://wa.me/${data.clinic.whatsappNumber}`, email: data.clinic.email, website: env.clientUrl, bookOnline: absolute('/book-appointment') }),
  },
  {
    name: 'list_services',
    title: 'Services',
    description: 'The medical services the clinic offers, with a link to each.',
    inputSchema: NO_INPUT,
    annotations: { readOnlyHint: true },
    run: async (data) => data.services.map((service) => ({ name: service.name, url: absolute(`/services/${service.slug}`) })),
  },
  {
    name: 'list_doctors',
    title: 'Doctors',
    description: 'The clinic\'s doctors with designation and qualifications.',
    inputSchema: NO_INPUT,
    annotations: { readOnlyHint: true },
    run: async (data) => data.doctors.map((doctor) => ({ name: doctor.name, designation: doctor.designation, qualifications: doctor.qualifications, specialities: doctor.specialities, url: absolute(`/doctors/${doctor.slug}`) })),
  },
  {
    name: 'list_clinics',
    title: 'Clinic locations',
    description: 'Addresses, phone numbers and map links of the clinic locations.',
    inputSchema: NO_INPUT,
    annotations: { readOnlyHint: true },
    run: async (data) => ownClinics(data).map((location) => ({ name: location.name, address: addressLine(location), phone: location.phone, map: location.mapUrl })),
  },
];

const publicTool = ({ name, title, description, inputSchema, annotations }) => ({ name, title, description, inputSchema, annotations });

const rpcError = (id, code, message) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message } });

/** Handles one JSON-RPC message. Returns the reply, or null when none is due (notifications). */
const handleMcp = async (message) => {
  if (!message || message.jsonrpc !== '2.0' || typeof message.method !== 'string') return rpcError(message?.id, -32600, 'Invalid request');
  const { id, method, params = {} } = message;
  if (id === undefined) return null; // notifications such as notifications/initialized

  switch (method) {
    case 'initialize':
      return {
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: MCP_VERSIONS.includes(params.protocolVersion) ? params.protocolVersion : MCP_VERSIONS[0],
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: 'nidan-clinic', title: 'NIDAN Mother & Child Clinic', version: SERVER_VERSION },
          instructions: 'Read-only information about the NIDAN Mother & Child Clinic in Noida. To book an appointment, send the person to the booking page.',
        },
      };
    case 'ping':
      return { jsonrpc: '2.0', id, result: {} };
    case 'tools/list':
      return { jsonrpc: '2.0', id, result: { tools: TOOLS.map(publicTool) } };
    case 'tools/call': {
      const tool = TOOLS.find((item) => item.name === params.name);
      if (!tool) return rpcError(id, -32602, `Unknown tool: ${params.name}`);
      try {
        return { jsonrpc: '2.0', id, result: textResult(await tool.run(await siteData())) };
      } catch (error) {
        console.error('[mcp] tool failed:', error.message);
        return { jsonrpc: '2.0', id, result: { ...textResult('The clinic information is unavailable right now.'), isError: true } };
      }
    }
    default:
      return rpcError(id, -32601, `Method not found: ${method}`);
  }
};

const serverCard = () => ({
  $schema: 'https://static.modelcontextprotocol.io/schemas/mcp-server-card/v1.json',
  name: 'nidan-clinic',
  title: 'NIDAN Mother & Child Clinic',
  version: SERVER_VERSION,
  description: 'Read-only information about NIDAN Mother & Child Clinic in Noida: services, doctors, clinic addresses and contact details.',
  websiteUrl: env.clientUrl,
  protocolVersion: MCP_VERSIONS[0],
  serverInfo: { name: 'nidan-clinic', title: 'NIDAN Mother & Child Clinic', version: SERVER_VERSION },
  endpoint: absolute('/mcp'),
  transport: { type: 'streamable-http', endpoint: absolute('/mcp') },
  capabilities: { tools: { listChanged: false } },
  authentication: { required: false },
  tools: TOOLS.map(publicTool),
});

module.exports = { pageExtras, linkHeader, markdownFor, llmsTxt, handleMcp, serverCard };
