# NVIDIA Nemotron — private Preview evaluation

Nemotron is added as an isolated evaluation provider. It is **not** connected to the live Ask AI routing.

## Current production routing remains unchanged

- Free accounts continue to use Gemini.
- Premium accounts continue to use Claude.
- `api/ask.js` is not modified and does not import the NVIDIA provider.
- Nemotron calls do not reserve or consume StudyMate quotas and do not touch payment, subscription, or classroom-cache data.

## Preview-only controls

The private endpoint is `POST /api/nemotron-test`. It returns 404 unless all required conditions are met:

1. `NEMOTRON_TEST_ENABLED=1`
2. The request has a valid Supabase Bearer access token.
3. The verified Supabase user ID appears in `NEMOTRON_TEST_USER_IDS`.
4. `NVIDIA_API_KEY` is configured server-side.

The endpoint also applies IP, per-user-per-minute, and per-user-per-day rate limits. The default daily cap is 10; set `NEMOTRON_TEST_DAILY_CAP` to a positive integer no greater than 100 to override it.

Keep all four variables scoped to **Preview**. Do not add the NVIDIA key to source control, browser code, or a public environment variable. Production should not receive these variables.

## Test

After the branch Preview deployment is ready, send a request with a signed-in allowlisted user's access token:

```bash
curl -sS https://YOUR-PREVIEW-URL/api/nemotron-test \
  -H "Authorization: Bearer $SUPABASE_ACCESS_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"feature":"askAI","content":"Reply as JSON with an answer field: what is 7 × 8?"}'
```

A successful response includes `test.provider=nvidia`, model, output validation, token counts, latency, and `billed=false`. The endpoint makes at most one NVIDIA request and never retries or falls back to Gemini or Claude.

The provider currently sends text only. Image inputs are rejected rather than silently discarded. Live model availability, response quality, and actual latency still need a real Preview test.

## Deployment note

The endpoint is the 12th serverless function in the current `vercel.json` configuration. This is at the documented Hobby-plan function ceiling; do not add another API function without checking the current Vercel plan and deployment limits.
