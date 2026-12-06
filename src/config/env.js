import "dotenv/config";

/**
 * Central environment access. Fails fast on missing critical values so the
 * server never starts in a broken state. Secrets are never logged.
 */
export function requireEnv(name) {
  const value = process.env[name];
  if (!value || value.trim() === "") {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

export const env = {
  get port() {
    const raw = process.env.PORT;
    const parsed = raw ? Number(raw) : 5000;
    return Number.isInteger(parsed) && parsed > 0 ? parsed : 5000;
  },
  get dbUri() {
    return requireEnv("DB_URI");
  },
  get dbName() {
    return process.env.DB_NAME || "university-helpdesk";
  },
  get clientUrl() {
    return process.env.CLIENT_URL || "";
  },
  get betterAuthUrl() {
    return requireEnv("BETTER_AUTH_URL");
  },
  get betterAuthSecret() {
    return requireEnv("BETTER_AUTH_SECRET");
  },
  get nodeEnv() {
    return process.env.NODE_ENV || "development";
  },
  get isProduction() {
    return (process.env.NODE_ENV || "development") === "production";
  },
  /** Comma-separated list of emails that bootstrap as admins on first login. */
  get adminEmails() {
    return (process.env.ADMIN_EMAILS || "")
      .split(",")
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean);
  },
};
