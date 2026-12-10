/**
 * NVIDIA Nemotron provider — private evaluation only.
 * This module is intentionally NOT imported by api/ask.js.
 * Free remains Gemini; Premium remains Claude until a separately approved routing change.
 */
'use strict';

const { systemPromptFor } = require('./safety');

const NVIDIA_BASE_URL = 'https://integrate.api.nvidia.com/v1';
const DEFAULT_NVIDIA_MODEL = 'nvidia/nemotron-3-ultra-550b-a55b';
const NVIDIA_MODEL = (process.env.NVIDIA_MODEL || '').trim() || DEFAULT_NVIDIA_MODEL;
const MAX_TOKENS = 4096;
const TIMEOUT_MS = 25000;
const MIN_REMAINING_MS = 3000;

function toChatText(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return String(content || '');
  const parts = [];
  for (const block of content) {
    if (!block || typeof block !== 'object') continue;
    if (block.type === 'image') return null;
    if (block.type === 'text' && typeof block.text === 'string') parts.push(block.text);
  }
  return parts.join('\n\n');
}

function stripThinking(value) {
  return String(value || '')
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/<think>[\s\S]*$/i, '')
    .trim();
}

async function askNemotron(content, options = {}) {
  const started = Date.now();
  const key = (process.env.NVIDIA_API_KEY || '').trim();
  if (!key) return { ok: false, reason: 'not_configured', attempts: 0, elapsedMs: 0 };

  const userText = toChatText(content);
  if (userText === null) return { ok: false, reason: 'images_unsupported', attempts: 0, elapsedMs: 0 };

  const deadlineAt = Number.isFinite(options.deadlineAt) ? options.deadlineAt : started + 27000;
  const remaining = deadlineAt - Date.now();
  if (remaining < MIN_REMAINING_MS) return { ok: false, reason: 'deadline_exceeded', attempts: 0, elapsedMs: Date.now() - started };

  const controller = new AbortController();
  const timeout = Math.min(Number.isFinite(options.timeoutMs) ? options.timeoutMs : TIMEOUT_MS, remaining);
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const payload = {
      model: NVIDIA_MODEL,
      messages: [
        { role: 'system', content: systemPromptFor() },
        { role: 'user', content: userText }
      ],
      max_tokens: Math.min(Number.isInteger(options.maxTokens) && options.maxTokens > 0 ? options.maxTokens : MAX_TOKENS, MAX_TOKENS),
      stream: false
    };
    const upstream = await fetch(NVIDIA_BASE_URL + '/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: 'Bearer ' + key
      },
      body: JSON.stringify(payload),
      signal: controller.signal
    });

    if (!upstream.ok) {
      const status = upstream.status;
      const reason = status === 401 || status === 403 ? 'auth_error'
        : status === 404 ? 'model_not_found'
        : status === 429 ? 'rate_limited'
        : status === 400 || status === 422 ? 'bad_request'
        : status === 408 || status === 504 ? 'timeout' : 'upstream_error';
      console.error('[nvidia] upstream failure', status, reason, 'model=' + NVIDIA_MODEL);
      return { ok: false, reason, status, attempts: 1, elapsedMs: Date.now() - started };
    }

    let data;
    try { data = await upstream.json(); }
    catch (_) { return { ok: false, reason: 'empty_response', attempts: 1, elapsedMs: Date.now() - started }; }

    const choice = data && Array.isArray(data.choices) ? data.choices[0] : null;
    const raw = choice && choice.message && typeof choice.message.content === 'string' ? choice.message.content : '';
    const text = stripThinking(raw);
    const finishReason = typeof (choice && choice.finish_reason) === 'string' ? choice.finish_reason : null;
    if (!text) {
      return { ok: false, reason: finishReason === 'length' ? 'truncated' : 'empty_response', attempts: 1, elapsedMs: Date.now() - started };
    }

    const usage = data.usage || {};
    return {
      ok: true,
      content: [{ type: 'text', text }],
      tokens: {
        in: Number.isFinite(usage.prompt_tokens) ? usage.prompt_tokens : null,
        out: Number.isFinite(usage.completion_tokens) ? usage.completion_tokens : null
      },
      finishReason,
      attempts: 1,
      elapsedMs: Date.now() - started
    };
  } catch (err) {
    const timedOut = err && err.name === 'AbortError';
    console.error('[nvidia] request failed', timedOut ? 'timeout' : 'network_error', 'model=' + NVIDIA_MODEL);
    return { ok: false, reason: timedOut ? 'timeout' : 'network_error', attempts: 1, elapsedMs: Date.now() - started };
  } finally {
    clearTimeout(timer);
  }
}

module.exports = { askNemotron, NVIDIA_MODEL, DEFAULT_NVIDIA_MODEL, NVIDIA_BASE_URL, stripThinking };
