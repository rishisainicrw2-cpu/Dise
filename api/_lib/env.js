// All configuration comes from environment variables. Secrets are never sent to the browser.
export const env = (k, d = "") => (process.env[k] === undefined || process.env[k] === "" ? d : process.env[k]);

export const cfg = () => ({
  repo: env("GITHUB_REPO", "rishisainicrw2-cpu/Dise"),
  branch: env("GITHUB_BRANCH", "main"),
  githubApi: env("GITHUB_API_URL", "https://api.github.com"),
  aiUrl: env("AI_GATEWAY_URL", "https://ai-gateway.vercel.sh/v1"),
  aiModel: env("AI_MODEL", "anthropic/claude-sonnet-5"),
  telegramApi: env("TELEGRAM_API_URL", "https://api.telegram.org"),
  siteUrl: env("SITE_URL", "https://dise.us.mw").replace(/\/+$/, ""),
  timezone: env("SITE_TIMEZONE", "Asia/Kolkata")
});

// Which settings are present (booleans only, safe to show in the dashboard).
export const configStatus = () => ({
  adminPassword: !!env("ADMIN_PASSWORD"),
  sessionSecret: env("SESSION_SECRET").length >= 32,
  githubToken: !!env("GITHUB_TOKEN"),
  aiGatewayKey: !!env("AI_GATEWAY_API_KEY"),
  mediaStorage: env("DISE_STORAGE") === "local" || !!env("BLOB_READ_WRITE_TOKEN"),
  dataStorage: env("DISE_STORAGE") === "local" || !!env("DATA_BLOB_READ_WRITE_TOKEN") || !!env("BLOB_STORE_ID"),
  telegramBotToken: !!env("TELEGRAM_BOT_TOKEN"),
  telegramAdminId: !!env("TELEGRAM_ADMIN_ID"),
  telegramWebhookSecret: env("TELEGRAM_WEBHOOK_SECRET").length >= 16
});

export const todayInZone = (tz = cfg().timezone) => new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
