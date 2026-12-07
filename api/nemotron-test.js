'use strict';

/**
 * Private Nemotron evaluation endpoint.
 *
 * This is intentionally separate from /api/ask. It cannot be called by
 * ordinary signed-in students: deployment must explicitly enable it and
 * provide a private test secret. Keep that secret out of the app/frontend.
 */
const crypto = require('node:crypto');
const { askNemotron, MAX_INPUT_CHARS } = require('./_lib/nemotron');
const { systemPromptFor } = require('./_lib/safety');

function secretMatches(received, expected) {
  if (typeof received !== 'string' || typeof expected !== 'string' || !received || !expected) return false;
  const a = Buffer.from(received);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed.' });
    return;
  }

  if (process.env.NEMOTRON_TEST_ENABLED !== 'true' || !process.env.NEMOTRON_TEST_SECRET) {
    res.status(404).json({ error: 'Not found.' });
    return;
  }

  if (!secretMatches(req.headers['x-nemotron-test-secret'], process.env.NEMOTRON_TEST_SECRET)) {
    res.status(401).json({ error: 'Unauthorized.' });
    return;
  }

  const content = req.body && req.body.content;
  if (typeof content !== 'string' || !content.trim() || content.length > MAX_INPUT_CHARS) {
    res.status(400).json({ error: 'Provide a non-empty text prompt within the test limit.' });
    return;
  }

  const result = await askNemotron(content, { systemPrompt: systemPromptFor() });
  if (!result.ok) {
    res.status(result.status || 502).json({ error: result.error || 'Nemotron test request failed.' });
    return;
  }

  res.status(200).json({
    provider: 'nemotron',
    model: result.model,
    content: result.content,
    usage: result.tokens
  });
};
