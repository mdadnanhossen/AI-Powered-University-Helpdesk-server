import { betterAuth } from "better-auth";
import { mongodbAdapter } from "better-auth/adapters/mongodb";
import { env } from "./env.js";
import { getClient, getDb } from "./db.js";

/**
 * Server-side Better Auth instance.
 *
 * Mirrors the Next.js client config (same DB_URI/DB_NAME, same secret, same
 * baseURL) so session cookies issued by the client verify here. We never read
 * or decode session cookies ourselves — always auth.api.getSession({ headers }).
 */
export const auth = betterAuth({
  appName: "AI University Helpdesk",
  baseURL: env.betterAuthUrl,
  secret: env.betterAuthSecret,
  database: mongodbAdapter(getDb(), { client: getClient() }),
  emailAndPassword: {
    enabled: true,
  },
  // The browser client runs on CLIENT_URL; allow it as a trusted origin for
  // Better Auth's CSRF/origin checks. No wildcard origins.
  trustedOrigins: env.clientUrl
    ? env.clientUrl.split(",").map((u) => u.trim()).filter(Boolean)
    : [],
});

/**
 * Resolves the Better Auth session for an incoming Express request.
 *
 * Returns { session, user, headers } | null. `headers` carries any Set-Cookie
 * Better Auth produced (session refresh) so the caller can forward it. The
 * cookie name/format is an internal Better Auth detail — we only pass the raw
 * request headers and never decode the token ourselves.
 */
export async function getSessionFromRequest(req) {
  try {
    const result = await auth.api.getSession({
      headers: req.headers,
      returnHeaders: true,
    });
    if (!result?.response) return null;
    return {
      session: result.response.session,
      user: result.response.user,
      headers: result.headers,
    };
  } catch {
    return null;
  }
}

/** Forwards any Set-Cookie headers Better Auth produced (e.g. session refresh). */
export function forwardAuthCookies(authResult, res) {
  const headers = authResult?.headers;
  if (!headers || typeof headers.getSetCookie !== "function") return;
  for (const cookie of headers.getSetCookie()) {
    res.append("Set-Cookie", cookie);
  }
}
