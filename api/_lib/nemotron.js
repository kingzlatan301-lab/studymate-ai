'use strict';

/**
 * Private NVIDIA Nemotron adapter for controlled StudyMate evaluation.
 *
 * This adapter is deliberately NOT wired into the student-facing provider
 * router. The only initial caller is api/nemotron-test.js, which requires a
 * server-side feature flag and a private test secret.
 */
const NVIDIA_CHAT_COMPLETIONS_URL = 'https://integrate.api.nvidia.com/v1/chat/completions';
const DEFAULT_MODEL = 'nvidia/nemotron-3-ultra-550b-a55b';
const MAX_INPUT_CHARS = 6000;
const MAX_OUTPUT_TOKENS = 2048;
const TIMEOUT_MS = 22_000;

async function askNemotron(content, options = {}) {
  if (typeof content !== 'string' || !content.trim() || content.length > MAX_INPUT_CHARS) {
    return { ok: false, status: 400, error: 'Invalid test prompt.' };
  }

  const apiKey = process.env.NVIDIA_API_KEY;
  if (!apiKey) {
    return { ok: false, status: 503, error: 'Nemotron is not configured on the server.' };
  }

  const model = process.env.NEMOTRON_MODEL || DEFAULT_MODEL;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), TIMEOUT_MS);

  try {
    const upstream = await fetch(NVIDIA_CHAT_COMPLETIONS_URL, {
      method: 'POST',
      headers: {
        'Authorization': 'Bearer ' + apiKey,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        model,
        messages: [
          { role: 'system', content: options.systemPrompt || '' },
          { role: 'user', content }
        ],
        max_tokens: MAX_OUTPUT_TOKENS,
        stream: false
      }),
      signal: controller.signal
    });

    if (!upstream.ok) {
      // Never forward provider response bodies: they may contain account details.
      console.error('[nemotron] upstream request failed', upstream.status);
      return { ok: false, status: 502, error: 'Nemotron test request failed.' };
    }

    const data = await upstream.json();
    const answer = data && data.choices && data.choices[0] &&
      data.choices[0].message && data.choices[0].message.content;
    if (typeof answer !== 'string' || !answer.trim()) {
      console.error('[nemotron] provider returned no usable text');
      return { ok: false, status: 502, error: 'Nemotron returned no usable answer.' };
    }

    const usage = data.usage || {};
    return {
      ok: true,
      model,
      content: [{ type: 'text', text: answer.trim() }],
      tokens: {
        in: Number.isFinite(usage.prompt_tokens) ? usage.prompt_tokens : null,
        out: Number.isFinite(usage.completion_tokens) ? usage.completion_tokens : null
      }
    };
  } catch (err) {
    console.error('[nemotron] request failed', err && err.name === 'AbortError' ? 'timeout' : 'network error');
    return { ok: false, status: 502, error: 'Nemotron test request failed.' };
  } finally {
    clearTimeout(timeout);
  }
}

module.exports = { askNemotron, DEFAULT_MODEL, MAX_INPUT_CHARS };
