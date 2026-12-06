/**
 * Shared integration-test helpers: app bootstrap, a guarded test-database
 * reset, Better Auth sign-up/sign-in helpers that capture session cookies,
 * and a tiny request wrapper that attaches a cookie to every call.
 *
 * The session cookie is produced by Better Auth itself (sign-up/sign-in
 * responses) — we never forge or decode it.
 */
import request from "supertest";
import { createApp } from "../src/app.js";
import { env } from "../src/config/env.js";
import {
  connectToMongoDB,
  disconnectFromMongoDB,
  getDb,
} from "../src/config/db.js";
import { ensureCollections } from "../src/setup/collections.js";

export const TEST_DB_NAME = "university-helpdesk-test";
export const ORIGIN = "http://localhost:3000";
export const TEST_PASSWORD = "Password123!";

let app = null;

/** Connect, wipe the dedicated test DB, recreate collections, build app. */
export async function initTestApp() {
  if (app) return app;
  if (env.dbName !== TEST_DB_NAME) {
    // Hard safety net: never run destructive test setup against a real DB.
    throw new Error(
      `Refusing to reset database "${env.dbName}" — expected "${TEST_DB_NAME}"`
    );
  }
  await connectToMongoDB();
  await getDb().dropDatabase();
  await ensureCollections();
  app = createApp();
  return app;
}

export async function closeTestApp() {
  await disconnectFromMongoDB();
  app = null;
}

/** Extract all Set-Cookie values as a single Cookie request header. */
export function cookieFrom(res) {
  const setCookies = res.headers["set-cookie"] || [];
  return setCookies.map((c) => c.split(";")[0]).join("; ");
}

/**
 * Sign up a user through Better Auth and return the raw cookie header plus
 * the Better Auth user object (id is a 24-hex ObjectId string).
 */
export async function signUp({ email, name }) {
  const res = await request(app)
    .post("/api/auth/sign-up/email")
    .set("Origin", ORIGIN)
    .send({ email, password: TEST_PASSWORD, name });
  if (res.status >= 400) {
    throw new Error(
      `sign-up failed (${res.status}) for ${email}: ${JSON.stringify(res.body)}`
    );
  }
  return {
    cookie: cookieFrom(res),
    setCookies: res.headers["set-cookie"] || [],
    body: res.body,
  };
}

/** Sign in an existing user and return the cookie header. */
export async function signIn({ email }) {
  const res = await request(app)
    .post("/api/auth/sign-in/email")
    .set("Origin", ORIGIN)
    .send({ email, password: TEST_PASSWORD });
  if (res.status >= 400) {
    throw new Error(
      `sign-in failed (${res.status}) for ${email}: ${JSON.stringify(res.body)}`
    );
  }
  return { cookie: cookieFrom(res), body: res.body };
}

/**
 * Returns a supertest-like request factory bound to the app. When `cookie`
 * is given, every request carries it (how authenticated flows are tested).
 */
export function apiAs(cookie) {
  const r = request(app);
  const bind = (method) => (path) => {
    const req = r[method](path);
    req.set("Origin", ORIGIN);
    if (cookie) req.set("Cookie", cookie);
    return req;
  };
  return {
    get: bind("get"),
    post: bind("post"),
    put: bind("put"),
    patch: bind("patch"),
    delete: bind("delete"),
    raw: r,
  };
}

/** Anonymous requester. */
export const anon = () => apiAs(null);

/** Fetch the authenticated user's own profile (also bootstraps it). */
export async function getProfile(cookie) {
  const res = await apiAs(cookie).get("/api/profile");
  if (res.status !== 200) {
    throw new Error(`GET /api/profile failed (${res.status})`);
  }
  return res.body.data;
}

/**
 * Promote a user to `staff` by editing studentProfiles directly — this is the
 * documented production procedure too (there is no staff-bootstrap env var).
 */
export async function promoteToStaff(userId) {
  const result = await getDb()
    .collection("studentProfiles")
    .updateOne({ userId }, { $set: { role: "staff" } });
  if (result.matchedCount !== 1) {
    throw new Error(`No profile found for userId ${userId}`);
  }
}
