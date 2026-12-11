/**
 * DISE – Telegram → Google Drive uploader (Google Apps Script Web App)
 *
 * Runs as YOU (the person who deploys it), so files are saved into your Drive with DriveApp.
 * No API keys are used. The only credential is a shared secret that you type into
 *   Project Settings → Script properties → UPLOAD_SECRET
 * and into the Vercel environment variable GOOGLE_SCRIPT_SECRET. Never write the secret in this file.
 */
var DEFAULT_FOLDER_ID = '1_leAKWAlXSsq3NtUYfZvzV7q4-ZwXdTU'; // DISE Study Material (not a secret). Override with Script property DRIVE_FOLDER_ID.
var MAX_BYTES = 25 * 1024 * 1024;

// Run this ONCE from the editor (▶ Run → authorizeOnce) to grant Drive access to your own script.
function authorizeOnce() {
  var f = DriveApp.getFolderById(folderId_());
  Logger.log('Authorized. Uploads will go to: ' + f.getName());
}

function doGet() { return ContentService.createTextOutput('DISE upload endpoint'); }

function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    var req = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    var secret = PropertiesService.getScriptProperties().getProperty('UPLOAD_SECRET');
    if (!secret || secret.length < 16 || !safeEqual_(String(req.secret || ''), secret)) return out_({ ok: false, error: 'unauthorized' });

    var name = clean_(req.name), mime = String(req.mimeType || 'application/octet-stream').slice(0, 100);
    var requestId = String(req.requestId || '');
    if (!name) return out_({ ok: false, error: 'invalid file name' });
    if (!/^[\w-]{1,100}$/.test(requestId)) return out_({ ok: false, error: 'invalid request id' });
    if (typeof req.data !== 'string' || !req.data.length) return out_({ ok: false, error: 'empty file' });
    if (req.data.length > MAX_BYTES * 1.4) return out_({ ok: false, error: 'file too large' });

    if (!lock.tryLock(25000)) return out_({ ok: false, error: 'busy, try again' });
    var cache = CacheService.getScriptCache(), key = 'req_' + requestId;
    var prev = cache.get(key);
    if (prev) { var p = JSON.parse(prev); p.duplicate = true; return out_(p); } // a retried request: do not save twice

    var bytes = Utilities.base64Decode(req.data);
    if (bytes.length > MAX_BYTES) return out_({ ok: false, error: 'file too large' });

    var folder = DriveApp.getFolderById(folderId_());
    var sub = String(req.subfolder || '');
    if (sub) {
      if (!/^[A-Za-z0-9 ._-]{1,40}$/.test(sub)) return out_({ ok: false, error: 'invalid folder name' });
      var it = folder.getFoldersByName(sub);
      folder = it.hasNext() ? it.next() : folder.createFolder(sub);
    }
    var file = folder.createFile(Utilities.newBlob(bytes, mime, name));
    file.setDescription('Uploaded through the DISE Telegram bot (Telegram ID ' + String(req.uploader || '').replace(/\D/g, '').slice(0, 15) + ')');
    var result = { ok: true, id: file.getId(), name: file.getName(), size: bytes.length };
    cache.put(key, JSON.stringify(result), 21600);
    return out_(result);
  } catch (err) {
    console.error(err);
    return out_({ ok: false, error: 'upload failed' }); // details stay in Apps Script's own logs, not in the reply
  } finally {
    try { lock.releaseLock(); } catch (x) { /* not held */ }
  }
}

function folderId_() { return PropertiesService.getScriptProperties().getProperty('DRIVE_FOLDER_ID') || DEFAULT_FOLDER_ID; }
function clean_(n) { n = String(n || '').replace(/[\\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/^[\s.]+|[\s.]+$/g, ''); return n.slice(0, 150); }
function out_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function safeEqual_(a, b) { // constant-time comparison
  var d = a.length ^ b.length;
  for (var i = 0; i < Math.max(a.length, b.length); i++) d |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return d === 0;
}
