import { getSessionFromRequest, forwardAuthCookies } from "../config/auth.js";
import { ensureProfile } from "../services/profileService.js";
import { ApiError } from "./apiError.js";

/**
 * Requires a valid Better Auth session.
 *
 * We never read/decode the session cookie ourselves — Better Auth's server
 * API (`auth.api.getSession({ headers })`) resolves it, and any Set-Cookie it
 * produces (e.g. session refresh) is forwarded back to the client.
 * Populates: req.user (Better Auth user), req.session, req.profile (our
 * studentProfiles doc, with role).
 */
export async function requireAuth(req, res, next) {
  try {
    const result = await getSessionFromRequest(req);
    if (!result || !result.session || !result.user) {
      return next(new ApiError(401, "Authentication required"));
    }
    forwardAuthCookies(result, res);
    req.user = result.user;
    req.session = result.session;
    req.profile = await ensureProfile(result.user);
    return next();
  } catch (err) {
    return next(err);
  }
}

/**
 * Attaches req.user/req.profile when a session exists, but does not reject
 * anonymous requests. Used for routes with different authed/anon behavior.
 */
export async function optionalAuth(req, res, next) {
  try {
    const result = await getSessionFromRequest(req);
    if (result && result.session && result.user) {
      forwardAuthCookies(result, res);
      req.user = result.user;
      req.session = result.session;
      req.profile = await ensureProfile(result.user);
    }
    return next();
  } catch (err) {
    return next(err);
  }
}
