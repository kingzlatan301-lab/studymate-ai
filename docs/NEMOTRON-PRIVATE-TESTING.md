# Private Nemotron testing

Nemotron is an evaluation-only provider. It is intentionally not connected to the student-facing `/api/ask` router.

## Server environment variables

Configure these only in the Vercel project's server-side environment settings:

- `NVIDIA_API_KEY`: NVIDIA API credential for the NIM chat-completions endpoint.
- `NEMOTRON_TEST_ENABLED`: set to `true` only while private evaluation is active.
- `NEMOTRON_TEST_SECRET`: a long, randomly generated secret used by the tester in the `x-nemotron-test-secret` request header.
- `NEMOTRON_MODEL`: optional model override. Defaults to `nvidia/nemotron-3-ultra-550b-a55b`.

Never put any of these values in `index.html`, browser JavaScript, a mobile app bundle, a public config file, or a repository secret committed as text. Do not share the test secret in screenshots or student-facing UI.

## Private test request

Send a POST request to `/api/nemotron-test` with:

- Header: `Content-Type: application/json`
- Header: `x-nemotron-test-secret: <private test secret>`
- JSON body: `{"content":"Explain Newton's second law with a worked school-level example."}`

The endpoint returns the provider/model, text answer, and token usage. It uses the same server-owned StudyMate safety prompt as the other providers and limits prompt size, output tokens, and request duration.

## Release boundary

Do not add a Nemotron selector to the app or route Free/Premium traffic to it. Current production routing remains Free → Gemini and Premium → Claude. Evaluate answer accuracy, curriculum alignment, structured-output reliability, latency, and actual provider cost before considering any future routing change. Disable testing by setting `NEMOTRON_TEST_ENABLED` to anything other than `true` or removing the test secret.
