# DISE AI Website Manager — setup

Dashboard: `/dashboard` (e.g. https://dise.us.mw/dashboard). Telegram webhook: `/api/telegram`.

## Environment variables (Vercel → Project → Settings → Environment Variables)
| Name | Who sets it | Notes |
|---|---|---|
| ADMIN_PASSWORD | you | dashboard login (long, unique) |
| GITHUB_TOKEN | you | fine-grained token, repo `Dise` only: Contents = Read & write, Commit statuses = Read |
| AI_GATEWAY_API_KEY | you | Vercel → AI Gateway → API keys |
| BLOB_READ_WRITE_TOKEN | set (public media store `dise-media`) | |
| DATA_BLOB_READ_WRITE_TOKEN | you (1 click) | private store `dise-data`: Storage → dise-data → Connect Project → custom prefix `DATA` → env name must be `DATA_BLOB_READ_WRITE_TOKEN` |
| TELEGRAM_BOT_TOKEN | you | from @BotFather (/newbot) |
| TELEGRAM_ADMIN_ID | you | your numeric Telegram id (e.g. from @userinfobot) |
| SESSION_SECRET, TELEGRAM_WEBHOOK_SECRET | set | random, secret |
| GITHUB_REPO, GITHUB_BRANCH, AI_MODEL, SITE_URL | set | |

Redeploy after adding variables, log in, open **Telegram Bot Settings** and press *Connect webhook*.

## Use
Write a request in the AI Assistant (or Telegram) → read the preview → Publish. Every publish is a Git commit (history = backups).
Limits: web uploads ≤ 4.4 MB (Vercel body limit); send bigger PDFs (≤ 15 MB) via Telegram. Rate limiting is per server instance (best effort).
Tests: `npm test` (API, mocked GitHub/AI/Telegram) and `node tests/ui.mjs` (browser, phone + desktop).
