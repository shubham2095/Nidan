const router = require('express').Router();
const c = require('../controllers/seo.controller');
const { apiLimiter } = require('../middleware/rateLimit');

router.get('/robots.txt', c.robots);
router.get('/sitemap.xml', c.sitemap);
router.get('/llms.txt', c.llms);
router.get('/.well-known/mcp/server-card.json', c.mcpServerCard);
router.options('/mcp', c.mcpPreflight);
router.post('/mcp', apiLimiter, c.mcp);
router.get('/mcp', c.mcpNotAllowed);

module.exports = router;
