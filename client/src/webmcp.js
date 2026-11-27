// WebMCP: tells AI agents running in the browser what they can do on this site (Chrome's navigator.modelContext).
// Does nothing in browsers without it.
const text = (value) => ({ content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }] });
const PAGES = { home: '/', about: '/about-us', doctors: '/doctors', services: '/services', gallery: '/gallery', blog: '/blog', testimonials: '/testimonials', contact: '/contact-us', 'book-appointment': '/book-appointment' };

const loadSite = async () => {
  const response = await fetch('/api/public/site', { headers: { Accept: 'application/json' } });
  if (!response.ok) throw new Error('The clinic information is unavailable right now.');
  return response.json();
};

const tools = [
  {
    name: 'get_clinic_contact',
    description: 'Phone numbers, WhatsApp, email and addresses of the NIDAN Mother & Child Clinic locations.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true },
    async execute() {
      const site = await loadSite();
      const { clinic = {} } = site.settings || {};
      const clinics = (site.locations || []).filter((location) => location.isOwnClinic).map((l) => ({ name: l.name, address: [l.address, l.city, l.state].filter(Boolean).join(', '), phone: l.phone }));
      return text({ name: clinic.name, phone: clinic.phonePrimary, email: clinic.email, whatsapp: clinic.whatsappNumber, clinics });
    },
  },
  {
    name: 'list_services',
    description: 'The medical services offered by the clinic.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true },
    async execute() {
      const site = await loadSite();
      return text((site.services || []).map((service) => ({ name: service.name, url: `${window.location.origin}/services/${service.slug}` })));
    },
  },
  {
    name: 'open_page',
    description: 'Open a page of the website, for example the appointment booking page.',
    inputSchema: { type: 'object', properties: { page: { type: 'string', enum: Object.keys(PAGES), description: 'Which page to open' } }, required: ['page'], additionalProperties: false },
    async execute({ page } = {}) {
      if (!PAGES[page]) return { ...text(`Unknown page. Choose one of: ${Object.keys(PAGES).join(', ')}`), isError: true };
      window.location.assign(PAGES[page]);
      return text(`Opening ${PAGES[page]}`);
    },
  },
];

try {
  const modelContext = typeof navigator !== 'undefined' ? navigator.modelContext : undefined;
  if (modelContext?.registerTool) for (const tool of tools) modelContext.registerTool(tool);
} catch {
  // an agent API that is missing or already has these tools must never break the website
}
