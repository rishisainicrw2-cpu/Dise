// All configuration comes from environment variables. Secrets are never sent to the browser.
export const env = (k, d = "") => (process.env[k] === undefined || process.env[k] === "" ? d : process.env[k]);

// AI providers, tried in this order (a provider is used only if its key is set).
// Gemini and Groq both offer free API keys and an OpenAI-compatible endpoint.
export const aiProviders = () => [
  { name: "Google Gemini", keyVar: "GEMINI_API_KEY", url: env("GEMINI_API_URL", "https://generativelanguage.googleapis.com/v1beta/openai"), models: [env("GEMINI_MODEL"), "gemini-3.8-flash", "gemini-3.5-flash-lite", "gemini-flash-latest", "gemini-2.5-flash"].filter(Boolean) },
  { name: "Groq", keyVar: "GROQ_API_KEY", url: env("GROQ_API_URL", "https://api.groq.com/openai/v1"), models: [env("GROQ_MODEL"), "llama-3.3-70b-versatile", "openai/gpt-oss-120b", "openai/gpt-oss-20b", "llama-3.1-8b-instant"].filter(Boolean) },
  { name: "Vercel AI Gateway", keyVar: "AI_GATEWAY_API_KEY", url: env("AI_GATEWAY_URL", "https://ai-gateway.vercel.sh/v1"), models: [env("AI_MODEL", "anthropic/claude-sonnet-5")] }
].map(p => ({ ...p, key: env(p.keyVar) })).filter(p => p.key);

// The owner's Telegram ID. ADMIN_TELEGRAM_ID is accepted as an alias of TELEGRAM_ADMIN_ID.
export const ownerId = () => env("TELEGRAM_ADMIN_ID") || env("ADMIN_TELEGRAM_ID");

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
  aiGatewayKey: aiProviders().length > 0,
  mediaStorage: env("DISE_STORAGE") === "local" || !!env("BLOB_READ_WRITE_TOKEN"),
  dataStorage: env("DISE_STORAGE") === "local" || !!env("DATA_BLOB_READ_WRITE_TOKEN") || !!env("BLOB_STORE_ID"),
  telegramBotToken: !!env("TELEGRAM_BOT_TOKEN"),
  telegramAdminId: !!ownerId(),
  driveScriptUrl: !!env("GOOGLE_SCRIPT_URL"),
  driveScriptSecret: env("GOOGLE_SCRIPT_SECRET").length >= 16,
  telegramWebhookSecret: env("TELEGRAM_WEBHOOK_SECRET").length >= 16
});

export const todayInZone = (tz = cfg().timezone) => new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
