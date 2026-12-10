'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const providerPath = path.resolve(__dirname, '../api/_lib/nvidia.js');

test('Nemotron refuses to call NVIDIA when the server key is missing', async () => {
  const oldKey = process.env.NVIDIA_API_KEY;
  const oldFetch = global.fetch;
  let calls = 0;
  try {
    delete process.env.NVIDIA_API_KEY;
    global.fetch = async () => { calls++; throw new Error('unexpected network call'); };
    delete require.cache[providerPath];
    const { askNemotron } = require(providerPath);
    const result = await askNemotron('test prompt');
    assert.equal(result.reason, 'not_configured');
    assert.equal(calls, 0);
  } finally {
    if (oldKey === undefined) delete process.env.NVIDIA_API_KEY; else process.env.NVIDIA_API_KEY = oldKey;
    global.fetch = oldFetch;
    delete require.cache[providerPath];
  }
});

test('Nemotron uses the fixed NVIDIA endpoint, server safety prompt, one attempt, and strips think blocks', async () => {
  const oldKey = process.env.NVIDIA_API_KEY;
  const oldFetch = global.fetch;
  const secret = 'test-only-nvidia-key';
  let calls = 0;
  let request;
  try {
    process.env.NVIDIA_API_KEY = secret;
    global.fetch = async (url, options) => {
      calls++;
      request = { url, options };
      return new Response(JSON.stringify({
        choices: [{ message: { content: '<think>private reasoning</think>Final answer: 42.' }, finish_reason: 'stop' }],
        usage: { prompt_tokens: 12, completion_tokens: 8 }
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    };
    delete require.cache[providerPath];
    const { askNemotron, NVIDIA_BASE_URL, DEFAULT_NVIDIA_MODEL } = require(providerPath);
    const result = await askNemotron('What is 6 × 7?');
    assert.equal(calls, 1);
    assert.equal(request.url, NVIDIA_BASE_URL + '/chat/completions');
    assert.equal(request.options.headers.Authorization, 'Bearer ' + secret);
    const payload = JSON.parse(request.options.body);
    assert.equal(payload.model, DEFAULT_NVIDIA_MODEL);
    assert.match(payload.messages[0].content, /StudyMate AI/);
    assert.equal(result.ok, true);
    assert.equal(result.content[0].text, 'Final answer: 42.');
    assert.equal(JSON.stringify(result).includes('private reasoning'), false);
    assert.equal(JSON.stringify(result).includes(secret), false);
  } finally {
    if (oldKey === undefined) delete process.env.NVIDIA_API_KEY; else process.env.NVIDIA_API_KEY = oldKey;
    global.fetch = oldFetch;
    delete require.cache[providerPath];
  }
});

test('Nemotron rejects image input without sending it to NVIDIA', async () => {
  const oldKey = process.env.NVIDIA_API_KEY;
  const oldFetch = global.fetch;
  let calls = 0;
  try {
    process.env.NVIDIA_API_KEY = 'test-key';
    global.fetch = async () => { calls++; throw new Error('unexpected network call'); };
    delete require.cache[providerPath];
    const { askNemotron } = require(providerPath);
    const result = await askNemotron([{ type: 'text', text: 'describe this' }, { type: 'image', source: {} }]);
    assert.equal(result.reason, 'images_unsupported');
    assert.equal(calls, 0);
  } finally {
    if (oldKey === undefined) delete process.env.NVIDIA_API_KEY; else process.env.NVIDIA_API_KEY = oldKey;
    global.fetch = oldFetch;
    delete require.cache[providerPath];
  }
});

test('private endpoint is off by default and does no authentication or provider work', async () => {
  const oldEnabled = process.env.NEMOTRON_TEST_ENABLED;
  const oldFetch = global.fetch;
  try {
    delete process.env.NEMOTRON_TEST_ENABLED;
    global.fetch = async () => { throw new Error('endpoint must not fetch when disabled'); };
    const handler = require('../api/nemotron-test');
    const response = {
      statusCode: 200,
      status(code) { this.statusCode = code; return this; },
      json(value) { this.body = value; return this; },
      end() { this.ended = true; }
    };
    await handler({ method: 'POST', headers: {}, body: { content: 'test' } }, response);
    assert.equal(response.statusCode, 404);
    assert.equal(response.body.error, 'Not found.');
  } finally {
    if (oldEnabled === undefined) delete process.env.NEMOTRON_TEST_ENABLED; else process.env.NEMOTRON_TEST_ENABLED = oldEnabled;
    global.fetch = oldFetch;
  }
});

test('production ask handler remains isolated from the Nemotron provider', () => {
  const fs = require('node:fs');
  const ask = fs.readFileSync(path.resolve(__dirname, '../api/ask.js'), 'utf8');
  assert.doesNotMatch(ask, /_lib\/nvidia|askNemotron|NVIDIA_API_KEY|NEMOTRON_TEST/);
});
