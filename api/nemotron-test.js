/**
 * Private Nemotron evaluation endpoint.
 * Disabled unless NEMOTRON_TEST_ENABLED=1, authenticated, and user allowlisted.
 * Does not read or write quotas, subscriptions, payments, or classroom cache.
 */
'use strict';

const { getAuthedUser } = require('./_lib/plan');
const { isUsableOutput } = require('./_lib/validate-output');
const { askNemotron, NVIDIA_MODEL } = require('./_lib/nvidia');
const { buildContextBlock, applyToContent } = require('./_lib/bagley-context');
const { rateLimit, clientIp } = require('./_lib/ratelimit');
const logger = require('./_lib/log');

const MAX_TEXT_CHARS = 6000;
const DEADLINE_MS = 42000;
const DAY_SEC = 86400;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FEATURES = new Set(['askAI', 'practice', 'mockExam', 'flashcards', 'teachMe', 'studyMaterial', 'classroomNotes']);

function allowedIds() {
  return new Set(String(process.env.NEMOTRON_TEST_USER_IDS || '')
    .split(',').map(v => v.trim().toLowerCase()).filter(v => UUID_RE.test(v)));
}

function dailyCap() {
  const value = Number(process.env.NEMOTRON_TEST_DAILY_CAP);
  return Number.isInteger(value) && value > 0 && value <= 100 ? value : 10;
}

module.exports = async function handler(req, res) {
  const started = Date.now();
  if (req.method === 'OPTIONS') { res.status(204).end(); return; }
  if (req.method !== 'POST') { res.status(405).json({ error: 'Method not allowed.' }); return; }

  const notFound = () => res.status(404).json({ error: 'Not found.' });
  if (process.env.NEMOTRON_TEST_ENABLED !== '1' || !process.env.NVIDIA_API_KEY) { notFound(); return; }

  const ip = await rateLimit({ scope: 'nemotron-ip', id: clientIp(req), limit: 20 });
  if (ip.limited) { res.status(429).json({ error: 'Too many requests.' }); return; }

  const auth = req.headers && req.headers.authorization || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : null;
  if (!token) { res.status(401).json({ error: 'Sign-in required.', code: 'AUTH_REQUIRED' }); return; }
  const user = await getAuthedUser(token);
  if (!user || !user.id) { res.status(401).json({ error: 'Sign-in required.', code: 'AUTH_REQUIRED' }); return; }
  if (!allowedIds().has(String(user.id).toLowerCase())) { notFound(); return; }

  const minute = await rateLimit({ scope: 'nemotron-user', id: user.id, limit: 6 });
  if (minute.limited) { res.status(429).json({ error: 'Too many requests — wait a moment.' }); return; }
  const day = await rateLimit({ scope: 'nemotron-day', id: user.id, limit: dailyCap(), windowSec: DAY_SEC });
  if (day.limited) { res.status(429).json({ error: 'Daily Nemotron test cap reached.', code: 'DAILY_CAP' }); return; }

  const body = req.body || {};
  const feature = FEATURES.has(body.feature) ? body.feature : 'askAI';
  if (typeof body.content !== 'string' || !body.content.trim() || body.content.length > MAX_TEXT_CHARS) {
    res.status(400).json({ error: 'Content must be a non-empty text string under 6000 characters.' });
    return;
  }

  const context = feature === 'askAI' && body.bagleyContext !== undefined
    ? buildContextBlock(body.bagleyContext, body.contextTier === 'premium') : '';
  const content = context ? applyToContent(body.content, context) : body.content;
  const result = await askNemotron(content, { deadlineAt: started + DEADLINE_MS });

  if (!result.ok) {
    logger.error('nemotron_test_failed', { feature, reason: result.reason, status: result.status, elapsed_ms: result.elapsedMs });
    res.status(result.reason === 'not_configured' ? 503 : 502).json({
      error: 'Nemotron test call failed.',
      reason: result.reason,
      upstreamStatus: result.status || null,
      test: { provider: 'nvidia', model: NVIDIA_MODEL, billed: false }
    });
    return;
  }

  const usable = isUsableOutput(feature, result.content);
  logger.info('nemotron_test_call', {
    provider: 'nvidia', model: NVIDIA_MODEL, feature, usable,
    input_tokens: result.tokens && result.tokens.in,
    output_tokens: result.tokens && result.tokens.out,
    elapsed_ms: Date.now() - started
  });
  res.status(200).json({
    content: result.content,
    test: {
      provider: 'nvidia', model: NVIDIA_MODEL, feature, usable,
      finishReason: result.finishReason, tokens: result.tokens,
      latencyMs: result.elapsedMs, billed: false
    }
  });
};
