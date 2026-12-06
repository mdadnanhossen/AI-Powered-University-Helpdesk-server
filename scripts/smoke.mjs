/**
 * Authenticated end-to-end smoke test against a RUNNING server.
 *
 *   node scripts/smoke.mjs          (server must already be up: npm start)
 *
 * Signs up a clearly-identifiable smoke user, exercises every resource
 * endpoint (profile, tickets, FAQs, conversations/messages, feedback),
 * spot-checks authorization, then removes everything it created — including
 * the Better Auth user/session/account documents of the smoke user only.
 * Never touches any other user's data.
 */
import fs from "node:fs";

const envText = fs.readFileSync(
  new URL("../.env", import.meta.url),
  "utf8"
);
const envVal = (k) => (envText.match(new RegExp(`^${k}=(.*)$`, "m")) || [])[1]?.trim();
const PORT = envVal("PORT") || "5000";
const BASE = `http://localhost:${PORT}`;
const EMAIL = "smoke-test@nubt.test";
const PASSWORD = "Password123!";

const origin = envVal("CLIENT_URL");
const dbUri = envVal("DB_URI");
const dbName = envVal("DB_NAME") || "university-helpdesk";
if (!origin || !dbUri) throw new Error("Could not read CLIENT_URL/DB_URI from .env");

const cookieOf = (res) =>
  res.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");

const call = async (method, path, { cookie, body } = {}) => {
  const headers = {};
  if (origin) headers.Origin = origin;
  if (cookie) headers.Cookie = cookie;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let json = null;
  try {
    json = await res.json();
  } catch {
    /* non-JSON */
  }
  return { status: res.status, json, res };
};

const check = (label, cond, extra = "") => {
  console.log(`${cond ? "PASS" : "FAIL"}  ${label}${extra ? " — " + extra : ""}`);
  if (!cond) process.exitCode = 1;
};

async function cleanup() {
  const { MongoClient } = await import("mongodb");
  const client = new MongoClient(dbUri);
  try {
    await client.connect();
    const db = client.db(dbName);
    const user = await db.collection("user").findOne({ email: EMAIL });
    let convIds = [];
    if (user) {
      const convs = await db
        .collection("conversations")
        .find({ userId: user.id })
        .toArray();
      convIds = convs.map((c) => c._id);
      await db.collection("session").deleteMany({ userId: user.id });
      await db.collection("account").deleteMany({ userId: user.id });
      await db.collection("user").deleteOne({ _id: user._id });
    }
    const p = await db.collection("studentProfiles").deleteOne({ email: EMAIL });
    const t = await db.collection("tickets").deleteMany({
      subject: "Smoke test ticket please ignore",
    });
    const f = await db
      .collection("feedback")
      .deleteMany({ comment: "Smoke test feedback" });
    const c = await db.collection("conversations").deleteMany({
      title: "Smoke test conversation",
    });
    const m = await db
      .collection("messages")
      .deleteMany({ content: "Smoke test message" });
    console.log(
      `cleanup: user=${user ? 1 : 0} profile=${p.deletedCount} tickets=${t.deletedCount} feedback=${f.deletedCount} conversations=${c.deletedCount} messages=${m.deletedCount} (convIds=${convIds.length})`
    );
  } finally {
    await client.close();
  }
}

try {
  // --- auth -------------------------------------------------------------
  let r = await call("POST", "/api/auth/sign-up/email", {
    body: { email: EMAIL, password: PASSWORD, name: "Smoke Test User" },
  });
  if (r.status >= 400) {
    // Maybe the previous aborted attempt already created the user → sign in.
    r = await call("POST", "/api/auth/sign-in/email", {
      body: { email: EMAIL, password: PASSWORD },
    });
  }
  check("sign-up/sign-in", r.status < 400, `status=${r.status}`);
  const cookie = cookieOf(r.res);
  check("session cookie captured", cookie.length > 0);

  // --- profile ----------------------------------------------------------
  r = await call("GET", "/api/profile", { cookie });
  check(
    "GET /api/profile",
    r.status === 200 && r.json?.data?.email === EMAIL,
    `status=${r.status} role=${r.json?.data?.role}`
  );
  const userId = r.json?.data?.userId;

  r = await call("PUT", "/api/profile", {
    cookie,
    body: { bio: "Smoke test profile update", department: "English" },
  });
  check(
    "PUT /api/profile",
    r.status === 200 && r.json?.data?.bio === "Smoke test profile update",
    `status=${r.status}`
  );

  // role must not be client-settable
  r = await call("PUT", "/api/profile", { cookie, body: { role: "admin" } });
  check(
    "PUT /api/profile with role= rejected/ignored",
    r.status === 422 || r.json?.data?.role === "student",
    `status=${r.status}`
  );

  // --- tickets ----------------------------------------------------------
  r = await call("POST", "/api/tickets", {
    cookie,
    body: {
      subject: "Smoke test ticket please ignore",
      description: "Automated smoke test ticket created and removed by tooling.",
      category: "Other",
      priority: "low",
    },
  });
  check(
    "POST /api/tickets",
    r.status === 201 && /^TK-\d{6}-[A-Z0-9]{6}$/.test(r.json?.data?.ticketNumber || ""),
    `status=${r.status} number=${r.json?.data?.ticketNumber}`
  );
  const ticketId = r.json?.data?.id;

  r = await call("GET", "/api/tickets/my", { cookie });
  check(
    "GET /api/tickets/my",
    r.status === 200 && r.json?.data?.items?.some((i) => i.id === ticketId),
    `status=${r.status} total=${r.json?.data?.total}`
  );

  r = await call("GET", `/api/tickets/${ticketId}`, { cookie });
  check(
    "GET /api/tickets/:id",
    r.status === 200 && r.json?.data?.assignee === null,
    `status=${r.status}`
  );

  // --- faqs (public read) ----------------------------------------------
  r = await call("GET", "/api/faqs");
  check(
    "GET /api/faqs (public)",
    r.status === 200 && Array.isArray(r.json?.data?.items),
    `status=${r.status} total=${r.json?.data?.total}`
  );

  // --- conversations ----------------------------------------------------
  r = await call("POST", "/api/conversations", {
    cookie,
    body: { title: "Smoke test conversation", category: "General" },
  });
  check("POST /api/conversations", r.status === 201, `status=${r.status}`);
  const convId = r.json?.data?.id;

  r = await call("POST", `/api/conversations/${convId}/messages`, {
    cookie,
    body: { content: "Smoke test message" },
  });
  check(
    "POST /api/conversations/:id/messages",
    r.status === 201 && r.json?.data?.role === "user",
    `status=${r.status}`
  );

  r = await call("GET", `/api/conversations/${convId}/messages`, { cookie });
  check(
    "GET /api/conversations/:id/messages",
    r.status === 200 && r.json?.data?.items?.length === 1,
    `status=${r.status}`
  );

  r = await call("DELETE", `/api/conversations/${convId}`, { cookie });
  check("DELETE /api/conversations/:id", r.status === 200, `status=${r.status}`);

  // --- feedback ---------------------------------------------------------
  r = await call("POST", "/api/feedback", {
    cookie,
    body: { rating: 5, comment: "Smoke test feedback" },
  });
  check("POST /api/feedback", r.status === 201, `status=${r.status}`);

  r = await call("GET", "/api/feedback/my", { cookie });
  check(
    "GET /api/feedback/my",
    r.status === 200 && r.json?.data?.items?.length === 1,
    `status=${r.status}`
  );

  // --- authz spot-checks ------------------------------------------------
  r = await call("POST", "/api/faqs", {
    cookie,
    body: {
      question: "Smoke test FAQ that must be refused?",
      answer: "Students must never be able to create FAQs at all.",
      category: "Campus Services",
    },
  });
  check("POST /api/faqs as student → 403", r.status === 403, `status=${r.status}`);

  r = await call("GET", "/api/tickets", { cookie });
  check("GET /api/tickets as student → 403", r.status === 403, `status=${r.status}`);

  // --- sign out ---------------------------------------------------------
  r = await call("POST", "/api/auth/sign-out", { cookie, body: {} });
  check("POST /api/auth/sign-out", r.status < 400, `status=${r.status}`);
  r = await call("GET", "/api/profile", { cookie });
  check("profile after sign-out → 401", r.status === 401, `status=${r.status}`);
} catch (err) {
  console.error("SMOKE ERROR:", err.message);
  process.exitCode = 1;
} finally {
  await cleanup();
}
