const seo = require('../services/seo.service');
const agent = require('../services/agent.service');

const robots = (req, res) => {
  res.type('text/plain').set('Cache-Control', 'public, max-age=3600').send(seo.robotsTxt());
};

const sitemap = async (req, res) => {
  const xml = await seo.sitemapXml();
  res.type('application/xml').set('Cache-Control', 'public, max-age=3600').send(xml);
};

/**
 * Serves the React app's index.html with this page's own <head> (title, description, canonical, Open Graph), so link
 * previews and search engines see real text without running JavaScript. Missing pages answer 404.
 */
const page = (template) => async (req, res) => {
  if (!template) return res.status(503).type('text/plain').send('The website has not been built yet. Run `npm run build`.');

  const meta = await seo.metaFor(req.path);
  res.status(meta.status).set('Cache-Control', 'no-cache');
  if (meta.noindex) res.set('X-Robots-Tag', 'noindex, nofollow');
  // pages that exist also carry the data they would fetch on start-up, which saves the visitor a round trip
  const indexable = meta.status === 200 && !meta.noindex;
  const preload = indexable ? await seo.preloadFor(req.path) : null;

  res.vary('Accept');
  if (indexable) res.set('Link', agent.linkHeader(req.path));
  // agents that ask for Markdown get a much smaller version of the same page
  if (indexable && req.accepts(['html', 'text/markdown']) === 'text/markdown') {
    return res.type('text/markdown').send(await agent.markdownFor(req.path, meta));
  }
  const extras = indexable ? await agent.pageExtras(meta) : null;
  return res.type('html').send(seo.renderPage(template, meta, preload, extras));
};

const llms = async (req, res) => {
  res.type('text/plain').set('Cache-Control', 'public, max-age=3600').send(await agent.llmsTxt());
};

const publicJson = (res) => res.set('Access-Control-Allow-Origin', '*').set('Cache-Control', 'public, max-age=3600');

const mcpServerCard = (req, res) => {
  publicJson(res).json(agent.serverCard());
};

// MCP over HTTP (JSON-RPC, one request and one reply); read-only and open, like the website itself
const mcp = async (req, res) => {
  res.set('Access-Control-Allow-Origin', '*').set('Cache-Control', 'no-store');
  const body = req.body;
  if (Array.isArray(body)) {
    const replies = (await Promise.all(body.slice(0, 20).map(agent.handleMcp))).filter(Boolean);
    return replies.length ? res.json(replies) : res.status(202).end();
  }
  const reply = await agent.handleMcp(body);
  return reply ? res.json(reply) : res.status(202).end();
};

const mcpPreflight = (req, res) => {
  res.set({ 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type, Accept, MCP-Protocol-Version', 'Access-Control-Max-Age': '86400' }).status(204).end();
};

const mcpNotAllowed = (req, res) => res.set('Allow', 'POST, OPTIONS').status(405).json({ error: 'Send MCP messages with POST' });

module.exports = { robots, sitemap, page, llms, mcpServerCard, mcp, mcpPreflight, mcpNotAllowed };
