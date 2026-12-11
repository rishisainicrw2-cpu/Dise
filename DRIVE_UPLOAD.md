# Telegram → Google Drive upload (DISE)

People send files to the DISE Telegram bot. The bot checks who they are, then hands the file to a small
**Google Apps Script Web App** that runs as *you* and saves it into your Drive folder with `DriveApp`.
No Google API keys are used.

```
Telegram user ──► Vercel /api/telegram ──► (role check, duplicate check) ──► Apps Script Web App ──► Drive folder
                       │ secret token                  │ approvals + stats           │ UPLOAD_SECRET
                       └ TELEGRAM_WEBHOOK_SECRET       └ private Vercel Blob store   └ runs as you
```

## Who can do what

| Person | Upload to Drive | /approve /reject /users /stats | Website editing / AI |
|---|---|---|---|
| **Owner** (`TELEGRAM_ADMIN_ID`, or the alias `ADMIN_TELEGRAM_ID`) | yes (send `/upload`, or start the caption with `drive`) | yes | yes |
| Co-admin (invited with `/invite`) | same as owner's uploads | no | yes |
| **Approved user** | yes (just send a file) | no | **no** – their text never reaches the AI or website |
| Anyone else | no – gets "contact the DISE administrator" | no | no |

Approvals are stored in the private Blob store (`telegram/drive-access.json`), so they survive restarts and redeploys.
A new person who writes to the bot is recorded as *pending* and you get one message with their ID and `/approve <id>`.

## Commands
`/start` `/help` `/upload` – everyone approved. `/approve ID` `/reject ID` `/users` `/stats` – owner only.

* Owner: files go to the **website** flow as before, unless you send `/upload` (Drive mode for 30 min, `/upload off` to stop) or the caption starts with `drive`.
* **Folder choice:** after you send a file the bot asks *“Where should I save it?”* with buttons **Class 8th · Class 10th · Class 12th · Main folder · Cancel**. The file is saved only after you tap one (only the sender can tap; the question expires after 1 hour). If the caption already says `class 8`, `class 10` or `class 12`, it skips the question. The sub-folders are the ones that already exist in your Drive folder (created if missing).
* Supported: photos, documents/PDFs, video, audio, voice, video notes, GIFs/animations. Original file names are kept (photos get `photo-<id>.jpg`).
  Programs/scripts (`.exe .bat .js .sh .apk …`) are refused. **Telegram bots can only download files up to 20 MB.**
  Tip: send photos "as File" to keep full quality.

---

## Step 1 – Create the Apps Script (about 5 minutes)

1. Sign in to Google as **the account that owns the Drive folder** (`rishisainicrw678@gmail.com`).
2. Open <https://script.google.com> → **New project**. Name it `DISE Telegram Uploader`.
3. Delete everything in `Code.gs`, then paste the whole contents of `apps-script/Code.gs` from this repository.
4. (Optional but recommended) Click ⚙ **Project Settings** → tick **Show "appsscript.json" manifest file in editor**, open `appsscript.json`, and paste the contents of `apps-script/appsscript.json`.
5. ⚙ **Project Settings → Script properties → Add script property**
   * Property `UPLOAD_SECRET`, value: a long random string you make up (at least 16 characters, e.g. 32 random letters/digits). **Keep a copy – you will type the same string into Vercel.**
   * (Optional) `DRIVE_FOLDER_ID` = `1_leAKWAlXSsq3NtUYfZvzV7q4-ZwXdTU` — the code already defaults to this folder.
6. **Authorize once:** in the editor choose the function **`authorizeOnce`** in the toolbar and press **▶ Run**.
   Google asks for permission → **Review permissions** → choose your account → if you see "Google hasn't verified this app", click **Advanced → Go to DISE Telegram Uploader (unsafe)** → **Allow** (it needs access to your Drive to save files).
   The *Execution log* must say `Authorized. Uploads will go to: <your folder name>`. If it says "No item with the given ID", the folder ID is wrong or belongs to another account.

## Step 2 – Deploy it as a Web App

1. Top right **Deploy → New deployment** → ⚙ **Select type → Web app**.
2. **Execute as: Me**  ·  **Who has access: Anyone** (the secret is what protects it; Vercel's servers cannot sign in to Google).
3. **Deploy**, then copy the **Web app URL**. It looks like `https://script.google.com/macros/s/AKfy…/exec` and must end in `/exec`.
4. After you ever change the code: **Deploy → Manage deployments → ✏ Edit → Version: New version → Deploy** (the URL stays the same).

## Step 3 – Add the settings in Vercel

Vercel → project **dise** → **Settings → Environment Variables** (Production + Preview). Type them yourself; never paste them in chat or GitHub.

| Name | Value |
|---|---|
| `GOOGLE_SCRIPT_URL` | the Web app URL ending in `/exec` |
| `GOOGLE_SCRIPT_SECRET` | exactly the same string as `UPLOAD_SECRET` (mark it **Sensitive**) |
| `TELEGRAM_ADMIN_ID` | already set (your numeric ID). `ADMIN_TELEGRAM_ID` also works. |

Then **Deployments → ⋯ → Redeploy** so the new variables load.
The dashboard Overview will show `GOOGLE_SCRIPT_URL` / `GOOGLE_SCRIPT_SECRET` as configured once they are set.

## Step 4 – Telegram webhook

Already connected for your bot. To (re)connect: log in to the dashboard (`/dashboard`) → **Telegram** → **Connect webhook**.
That calls Telegram's `setWebhook` with `https://dise.us.mw/api/telegram` and your `TELEGRAM_WEBHOOK_SECRET` as the secret token (Telegram then sends it in the `X-Telegram-Bot-Api-Secret-Token` header, and the server rejects any request without it).
Check with `getWebhookInfo`: `url` must be `https://dise.us.mw/api/telegram` and `last_error_message` empty.

## Step 5 – First real test

1. In Telegram send your bot `/upload`, then a small PDF. You should see `✅ Saved to DISE Drive: …` with a link, and the file in the folder.
2. Ask a friend to message the bot. They get *"not authorized… contact the DISE administrator"*, you get a message with `/approve <id>`.
3. Send `/approve <id>`; the friend sends a file; check `/stats`.

## Troubleshooting
| Bot says | Meaning / fix |
|---|---|
| "Drive upload is not set up yet" | `GOOGLE_SCRIPT_URL` / `GOOGLE_SCRIPT_SECRET` missing or the URL does not end in `/exec`; redeploy Vercel after adding. |
| "unexpected reply… access Anyone" | Web app not deployed with **Anyone**, or you used the editor URL instead of the `/exec` URL. |
| "rejected the secret" | `GOOGLE_SCRIPT_SECRET` ≠ `UPLOAD_SECRET` (watch for spaces). |
| "Google Drive: upload failed" | Look in Apps Script → **Executions** for the error (permission not authorized, folder ID wrong…). |
| "larger than 20 MB" | Telegram limit for bots. Upload big videos to Drive directly, or send a link. |

## Security notes
* The bot token, webhook secret, script URL and script secret exist only as Vercel environment variables / Apps Script properties; they are never sent to the browser, stored in GitHub or echoed in Telegram.
* Every update must carry the webhook secret; the sender's numeric Telegram ID is checked on the server for every message.
* Approved users cannot reach the AI, website publishing or admin commands. Drive links are shown only to the owner/co-admins.
* Duplicate protection: Telegram retries (same update id), the same file sent twice (Telegram's `file_unique_id`, stored persistently), and Apps Script remembers each request id for 6 hours.
* Limits: 30 uploads per user per hour (best effort, per server instance). Files are saved as you; anyone with the folder link can open them if the folder is shared "anyone with the link" – keep private material in a different folder.
* The Web App is public but useless without the secret. To disable uploads instantly: **Deploy → Manage deployments → archive**, or change `UPLOAD_SECRET`.
