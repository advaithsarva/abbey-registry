const express    = require('express');
const router     = express.Router();
const requireAuth = require('../middleware/auth');
const { countTokens, generateDescription } = require('../services/claudeService');

// POST /api/ai/count-tokens
// Returns estimated token count and cost before generating
router.post('/count-tokens', requireAuth, async (req, res) => {
  try {
    if (!process.env.ANTHROPIC_API_KEY) {
      return res.status(503).json({ success: false, error: 'ANTHROPIC_API_KEY is not configured.' });
    }
    const result = await countTokens(req.body);
    res.json({ success: true, ...result });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/ai/generate-description
// Calls Claude and returns the generated description
router.post('/generate-description', requireAuth, async (req, res) => {
  try {
    if (!process.env.ANTHROPIC_API_KEY) {
      return res.status(503).json({ success: false, error: 'ANTHROPIC_API_KEY is not configured.' });
    }
    const result = await generateDescription(req.body);
    res.json({ success: true, ...result });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

module.exports = router;
