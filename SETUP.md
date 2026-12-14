# DISE AI Website Manager — setup

Dashboard: `/dashboard` (e.g. https://dise.us.mw/dashboard). Telegram webhook: `/api/telegram`.

## Environment variables (Vercel → Project → Settings → Environment Variables)
| Name | Who sets it | Notes |
|---|---|---|
| ADMIN_PASSWORD | you | dashboard login (long, unique) |
| GITHUB_TOKEN | you | fine-grained token, repo `Dise` only: Contents = Read & write, Commit statuses = Read |
| GEMINI_API_KEY and/or GROQ_API_KEY | you | free AI keys (aistudio.google.com/apikey, console.groq.com/keys). Tried in order Gemini → Groq → Vercel AI Gateway (AI_GATEWAY_API_KEY, needs a card) |
| BLOB_READ_WRITE_TOKEN | set (public media store `dise-media`) | |
| DATA_BLOB_READ_WRITE_TOKEN or BLOB_STORE_ID | set when `dise-data` is connected to the project | private store for drafts and logs |
| TELEGRAM_BOT_TOKEN | you | from @BotFather (/newbot) |
| TELEGRAM_ADMIN_ID | you | your numeric Telegram id (e.g. from @userinfobot) |
| SESSION_SECRET, TELEGRAM_WEBHOOK_SECRET | set | random, secret |
| GITHUB_REPO, GITHUB_BRANCH, AI_MODEL, SITE_URL | set | |

Redeploy after adding variables, log in, open **Telegram Bot Settings** and press *Connect webhook*.

## Use
Write a request in the AI Assistant (or Telegram) → read the preview → Publish. Every publish is a Git commit (history = backups).
Limits: web uploads ≤ 4.4 MB (Vercel body limit); send bigger PDFs (≤ 15 MB) via Telegram. Rate limiting is per server instance (best effort).
Tests: `npm test` (API, mocked GitHub/AI/Telegram) and `node tests/ui.mjs` (browser, phone + desktop).

## Telegram → Google Drive uploads
See **DRIVE_UPLOAD.md** (Apps Script, authorization, `GOOGLE_SCRIPT_URL`, `GOOGLE_SCRIPT_SECRET`, approvals).

## RBSE Class 10 online tests (Maths + Science)
- The two 50-question tests ("RBSE Class 10 Mathematics" / "RBSE Class 10 Science") are installed automatically the first time anyone opens the test list, and only once. If you delete one, it stays deleted; the dashboard button **Tests → Install RBSE Class 10 tests** adds back any that are missing (it never overwrites).
- Public URLs: `/online-tests/`, `/online-tests/rbse-class-10-maths/`, `/online-tests/rbse-class-10-science/`. The question-bank PDF is `assets/RBSE_Class_10_Maths_Science_100_MCQ_Practice_Set.pdf`.
- Pass mark: Dashboard → Tests → Edit → "Passing percentage" (default 33%). Duration, marks per question and questions are edited in the same screen.
- All questions are tagged "Practice". Only tag a question "Verified PYQ" (with year) after you have checked it against the official paper.
- Tests: `node tests/rbse10.mjs` and `PW=playwright node tests/rbse10-ui.mjs`.
