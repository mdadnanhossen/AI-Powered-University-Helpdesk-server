/**
 * Integration test suite — runs every API against the dedicated
 * `university-helpdesk-test` database through supertest (no listening port).
 *
 * Sessions are real Better Auth sessions: users are created via
 * /api/auth/sign-up/email and the returned Set-Cookie is replayed; cookies are
 * never forged or decoded in tests.
 */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { ObjectId } from "mongodb";
import {
  initTestApp,
  closeTestApp,
  signUp,
  apiAs,
  anon,
  getProfile,
  promoteToStaff,
  ORIGIN,
} from "./helpers.js";
import { getDb } from "../src/config/db.js";
import { errorHandler } from "../src/middleware/error.js";

/** Minimal res stub for calling the error handler directly. */
function makeRes() {
  return {
    statusCode: 0,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
}

const U = {}; // admin / staff / s1 / s2 → { cookie, profile, ... }
let t1; // ticket owned by student1
let t2; // ticket owned by student2

beforeAll(async () => {
  await initTestApp();

  const admin = await signUp({ email: "admin@nubt.test", name: "Admin User" });
  const staff = await signUp({ email: "staff@nubt.test", name: "Staff User" });
  const s1 = await signUp({ email: "student1@nubt.test", name: "Student One" });
  const s2 = await signUp({ email: "student2@nubt.test", name: "Student Two" });

  U.admin = { ...admin, profile: await getProfile(admin.cookie) };
  U.staff = { ...staff, profile: await getProfile(staff.cookie) };
  U.s1 = { ...s1, profile: await getProfile(s1.cookie) };
  U.s2 = { ...s2, profile: await getProfile(s2.cookie) };

  // No staff-bootstrap env var exists: promote via DB (documented procedure).
  await promoteToStaff(U.staff.profile.userId);
  U.staff.profile = await getProfile(U.staff.cookie);
});

afterAll(async () => {
  await closeTestApp();
});

// ---------------------------------------------------------------- auth
describe("authentication & session", () => {
  it("sign-up returns an httpOnly session cookie scoped to /", () => {
    expect(U.s1.cookie).toBeTruthy();
    const joined = U.s1.setCookies.join(" ;; ");
    expect(joined).toMatch(/better-auth\.session_token=/i);
    expect(joined).toMatch(/HttpOnly/i);
    expect(joined).toMatch(/Path=\//i);
  });

  it("GET /api/auth/get-session recognizes the session", async () => {
    const res = await apiAs(U.s1.cookie).get("/api/auth/get-session");
    expect(res.status).toBe(200);
    expect(JSON.stringify(res.body)).toContain("student1@nubt.test");
  });

  it("rejects requests without a session (401)", async () => {
    const res = await anon().get("/api/profile");
    expect(res.status).toBe(401);
    expect(res.body).toEqual({
      success: false,
      error: { message: "Authentication required" },
    });
  });

  it("rejects a tampered session cookie (401)", async () => {
    const bad = U.s1.cookie
      .split("; ")
      .map((c) => c.replace(/=.*/, "=not-a-real-token"))
      .join("; ");
    const res = await apiAs(bad).get("/api/profile");
    expect(res.status).toBe(401);
  });

  it("sign-out invalidates the session (401 afterwards)", async () => {
    const fresh = await signUp({ email: "logout@nubt.test", name: "Logout User" });
    expect((await apiAs(fresh.cookie).get("/api/profile")).status).toBe(200);

    const out = await apiAs(fresh.cookie).post("/api/auth/sign-out");
    expect(out.status).toBe(200);

    expect((await apiAs(fresh.cookie).get("/api/profile")).status).toBe(401);
  });
});

// ---------------------------------------------------------------- profile
describe("profile", () => {
  it("bootstraps roles server-side (ADMIN_EMAILS → admin, else student, staff via DB)", () => {
    expect(U.admin.profile.role).toBe("admin");
    expect(U.staff.profile.role).toBe("staff");
    expect(U.s1.profile.role).toBe("student");
    expect(U.s2.profile.role).toBe("student");
  });

  it("PUT /api/profile updates whitelisted fields", async () => {
    const res = await apiAs(U.s1.cookie).put("/api/profile").send({
      name: "Student One Updated",
      department: "Computer Science & Engineering",
      semester: "3rd Semester",
      studentId: "NUBT-2024-001",
      phone: "+1 555 0100",
      bio: "Second-year student.",
    });
    expect(res.status).toBe(200);
    expect(res.body.data.name).toBe("Student One Updated");
    expect(res.body.data.department).toBe("Computer Science & Engineering");
    expect(res.body.data.studentId).toBe("NUBT-2024-001");
  });

  it("never accepts a client-sent role or email (no self-promotion)", async () => {
    const res = await apiAs(U.s1.cookie).put("/api/profile").send({
      name: "Student One Updated",
      role: "admin",
      email: "attacker@nubt.test",
      userId: "000000000000000000000000",
    });
    expect(res.status).toBe(200);
    expect(res.body.data.role).toBe("student");
    expect(res.body.data.email).toBe("student1@nubt.test");

    const doc = await getDb()
      .collection("studentProfiles")
      .findOne({ userId: U.s1.profile.userId });
    expect(doc.role).toBe("student");
    expect(doc.email).toBe("student1@nubt.test");
  });

  it("rejects invalid profile payloads with 422 and field details", async () => {
    const res = await apiAs(U.s1.cookie).put("/api/profile").send({
      department: "Not A Department",
      semester: "9th Semester",
    });
    expect(res.status).toBe(422);
    expect(res.body.success).toBe(false);
    expect(Array.isArray(res.body.error.details)).toBe(true);
    expect(res.body.error.details.some((d) => d.path === "department")).toBe(true);
    expect(res.body.error.details.some((d) => d.path === "semester")).toBe(true);
  });

  it("rejects an empty update (422)", async () => {
    const res = await apiAs(U.s1.cookie).put("/api/profile").send({});
    expect(res.status).toBe(422);
  });
});

// ---------------------------------------------------------------- faqs
describe("faqs", () => {
  let publishedFaqId;
  let unpublishedFaqId;

  it("requires authentication for management (401)", async () => {
    const res = await anon().post("/api/faqs").send({
      question: "Anonymous attempt at creating an FAQ entry?",
      answer: "This should never be persisted anywhere at all.",
      category: "Campus Services",
    });
    expect(res.status).toBe(401);
  });

  it("students cannot manage FAQs (403)", async () => {
    const res = await apiAs(U.s1.cookie).post("/api/faqs").send({
      question: "How do I reset my password?",
      answer: "Use the forgot-password link on the login page.",
      category: "Campus Services",
    });
    expect(res.status).toBe(403);
  });

  it("staff can create published and unpublished FAQs", async () => {
    const published = await apiAs(U.staff.cookie).post("/api/faqs").send({
      question: "How do I reset my password?",
      answer: "Use the forgot-password link on the login page.",
      category: "Campus Services",
    });
    expect(published.status).toBe(201);
    expect(published.body.data.published).toBe(true);
    expect(published.body.data.views).toBe(0);
    publishedFaqId = published.body.data.id;

    const draft = await apiAs(U.staff.cookie).post("/api/faqs").send({
      question: "When are tuition instalments due this term?",
      answer: "Instalment deadlines are published on the fees page.",
      category: "Fees & Finance",
      published: false,
    });
    expect(draft.status).toBe(201);
    expect(draft.body.data.published).toBe(false);
    unpublishedFaqId = draft.body.data.id;
  });

  it("admin can create and delete FAQs too", async () => {
    const created = await apiAs(U.admin.cookie).post("/api/faqs").send({
      question: "Admin maintenance entry for the FAQ collection?",
      answer: "Temporary entry created and removed by the test suite.",
      category: "AI Assistant",
    });
    expect(created.status).toBe(201);

    const deleted = await apiAs(U.admin.cookie).delete(
      `/api/faqs/${created.body.data.id}`
    );
    expect(deleted.status).toBe(200);
    expect(deleted.body.data).toEqual({
      id: created.body.data.id,
      deleted: true,
    });
  });

  it("the public only sees published FAQs", async () => {
    const res = await anon().get("/api/faqs");
    expect(res.status).toBe(200);
    const ids = res.body.data.items.map((i) => i.id);
    expect(ids).toContain(publishedFaqId);
    expect(ids).not.toContain(unpublishedFaqId);
  });

  it("students never see unpublished FAQs even when asking for them", async () => {
    const res = await apiAs(U.s1.cookie).get("/api/faqs?published=false");
    expect(res.status).toBe(200);
    const ids = res.body.data.items.map((i) => i.id);
    expect(ids).not.toContain(unpublishedFaqId);
  });

  it("staff can list unpublished FAQs with ?published=false", async () => {
    const res = await apiAs(U.staff.cookie).get("/api/faqs?published=false");
    expect(res.status).toBe(200);
    expect(res.body.data.items.map((i) => i.id)).toContain(unpublishedFaqId);
  });

  it("GET /api/faqs/:id increments views without touching updatedAt", async () => {
    const first = await anon().get(`/api/faqs/${publishedFaqId}`);
    expect(first.status).toBe(200);
    const second = await anon().get(`/api/faqs/${publishedFaqId}`);
    expect(second.status).toBe(200);
    expect(second.body.data.views).toBe(first.body.data.views + 1);
    expect(second.body.data.updatedAt).toBe(first.body.data.updatedAt);
  });

  it("unpublished FAQ is 404 for the public, readable by staff", async () => {
    expect((await anon().get(`/api/faqs/${unpublishedFaqId}`)).status).toBe(404);
    const staffRead = await apiAs(U.staff.cookie).get(
      `/api/faqs/${unpublishedFaqId}`
    );
    expect(staffRead.status).toBe(200);
    expect(staffRead.body.data.published).toBe(false);
  });

  it("invalid FAQ id → 422, unknown id → 404", async () => {
    const bad = await anon().get("/api/faqs/not-an-object-id");
    expect(bad.status).toBe(422);
    const missing = await anon().get(`/api/faqs/${new ObjectId().toString()}`);
    expect(missing.status).toBe(404);
  });

  it("staff can update FAQs; students cannot (403)", async () => {
    // An empty body must be rejected, not silently "validated" by defaults.
    const empty = await apiAs(U.staff.cookie)
      .put(`/api/faqs/${publishedFaqId}`)
      .send({});
    expect(empty.status).toBe(422);

    const okRes = await apiAs(U.staff.cookie)
      .put(`/api/faqs/${publishedFaqId}`)
      .send({ answer: "Updated answer text written by staff." });
    expect(okRes.status).toBe(200);
    expect(okRes.body.data.answer).toBe("Updated answer text written by staff.");

    const denied = await apiAs(U.s1.cookie)
      .put(`/api/faqs/${publishedFaqId}`)
      .send({ answer: "Student attempt that must be refused." });
    expect(denied.status).toBe(403);
  });

  it("staff can delete FAQs; students cannot (403)", async () => {
    const denied = await apiAs(U.s1.cookie).delete(`/api/faqs/${publishedFaqId}`);
    expect(denied.status).toBe(403);

    const okRes = await apiAs(U.staff.cookie).delete(`/api/faqs/${publishedFaqId}`);
    expect(okRes.status).toBe(200);
    expect(okRes.body.data).toEqual({ id: publishedFaqId, deleted: true });
  });

  it("rejects invalid query values with 422", async () => {
    expect((await anon().get("/api/faqs?page=0")).status).toBe(422);
    expect((await anon().get("/api/faqs?limit=500")).status).toBe(422);
    expect((await anon().get("/api/faqs?category=Nonexistent")).status).toBe(422);
  });
});

// ---------------------------------------------------------------- tickets
describe("tickets", () => {
  it("rejects unauthenticated ticket creation (401)", async () => {
    const res = await anon().post("/api/tickets").send({
      subject: "Anonymous ticket attempt subject",
      description: "This request carries no session at all whatsoever.",
      category: "Other",
    });
    expect(res.status).toBe(401);
  });

  it("a student creates a ticket with a TK-YYMMDD-XXXXXX number", async () => {
    const res = await apiAs(U.s1.cookie).post("/api/tickets").send({
      subject: "Cannot access student portal",
      description: "The student portal shows a 500 error since this morning.",
      category: "IT Support",
      priority: "high",
    });
    expect(res.status).toBe(201);
    const data = res.body.data;
    expect(data.ticketNumber).toMatch(/^TK-\d{6}-[A-Z0-9]{6}$/);
    expect(data.status).toBe("open");
    expect(data.priority).toBe("high");
    expect(data.assignedTo).toBeNull();
    expect(data.studentName).toBeTruthy();
    expect(data.studentId).toBe("NUBT-2024-001");
    t1 = data;
  });

  it("rejects invalid ticket payloads with 422", async () => {
    const badCategory = await apiAs(U.s1.cookie).post("/api/tickets").send({
      subject: "Perfectly valid subject line",
      description: "Perfectly valid description body for the ticket request.",
      category: "Not A Category",
    });
    expect(badCategory.status).toBe(422);

    const shortSubject = await apiAs(U.s1.cookie).post("/api/tickets").send({
      subject: "Hi",
      description: "Perfectly valid description body for the ticket request.",
      category: "IT Support",
    });
    expect(shortSubject.status).toBe(422);
    expect(
      shortSubject.body.error.details.some((d) => d.path === "subject")
    ).toBe(true);
  });

  it("a second student creates their own ticket (default priority)", async () => {
    const res = await apiAs(U.s2.cookie).post("/api/tickets").send({
      subject: "Library card rejected at turnstile",
      description: "My library card is rejected at the turnstile every day.",
      category: "Library",
    });
    expect(res.status).toBe(201);
    expect(res.body.data.priority).toBe("medium");
    t2 = res.body.data;
  });

  it("GET /api/tickets/my returns only the caller's tickets", async () => {
    const mine = await apiAs(U.s1.cookie).get("/api/tickets/my");
    expect(mine.status).toBe(200);
    const ids = mine.body.data.items.map((i) => i.id);
    expect(ids).toContain(t1.id);
    expect(ids).not.toContain(t2.id);

    const theirs = await apiAs(U.s2.cookie).get("/api/tickets/my");
    const ids2 = theirs.body.data.items.map((i) => i.id);
    expect(ids2).toContain(t2.id);
    expect(ids2).not.toContain(t1.id);
  });

  it("students cannot use the staff listing (403)", async () => {
    expect((await apiAs(U.s1.cookie).get("/api/tickets")).status).toBe(403);
    expect((await apiAs(U.s2.cookie).get("/api/tickets")).status).toBe(403);
  });

  it("staff and admin listings include every student's tickets", async () => {
    for (const actor of [U.staff, U.admin]) {
      const res = await apiAs(actor.cookie).get("/api/tickets");
      expect(res.status).toBe(200);
      const ids = res.body.data.items.map((i) => i.id);
      expect(ids).toContain(t1.id);
      expect(ids).toContain(t2.id);
      expect(res.body.data.total).toBeGreaterThanOrEqual(2);
    }
  });

  it("staff can filter the listing by status and search", async () => {
    const open = await apiAs(U.staff.cookie).get("/api/tickets?status=open");
    expect(open.status).toBe(200);
    expect(open.body.data.items.every((i) => i.status === "open")).toBe(true);

    const search = await apiAs(U.staff.cookie)
      .get(`/api/tickets?search=${encodeURIComponent("Library card")}`);
    expect(search.status).toBe(200);
    expect(search.body.data.items.map((i) => i.id)).toContain(t2.id);

    // Regex metacharacters are escaped, not executed.
    const injected = await apiAs(U.staff.cookie)
      .get(`/api/tickets?search=${encodeURIComponent("(unclosed")}`);
    expect(injected.status).toBe(200);
  });

  it("students get 404 (not 403) for other students' tickets", async () => {
    expect((await apiAs(U.s2.cookie).get(`/api/tickets/${t1.id}`)).status).toBe(404);
    expect((await apiAs(U.s2.cookie).put(`/api/tickets/${t1.id}`).send({
      subject: "Hijack attempt with a long enough subject",
    })).status).toBe(404);
    expect((await apiAs(U.s2.cookie).get(`/api/tickets/${t1.id}`)).status).toBe(404);
  });

  it("invalid ticket id → 422, unknown id → 404, owner read → 200", async () => {
    expect((await apiAs(U.s1.cookie).get("/api/tickets/xyz")).status).toBe(422);
    expect(
      (await apiAs(U.s1.cookie).get(`/api/tickets/${new ObjectId().toString()}`))
        .status
    ).toBe(404);

    const own = await apiAs(U.s1.cookie).get(`/api/tickets/${t1.id}`);
    expect(own.status).toBe(200);
    expect(own.body.data.ticketNumber).toBe(t1.ticketNumber);
    expect(own.body.data.assignee).toBeNull();
  });

  it("owner can edit their open ticket; empty/invalid bodies → 422", async () => {
    const res = await apiAs(U.s1.cookie)
      .put(`/api/tickets/${t1.id}`)
      .send({ subject: "Student portal returns 500 error" });
    expect(res.status).toBe(200);
    expect(res.body.data.subject).toBe("Student portal returns 500 error");

    expect(
      (await apiAs(U.s1.cookie).put(`/api/tickets/${t1.id}`).send({})).status
    ).toBe(422);
    expect(
      (
        await apiAs(U.s1.cookie)
          .put(`/api/tickets/${t1.id}`)
          .send({ priority: "asap" })
      ).status
    ).toBe(422);
  });

  it("students cannot change status or assignment (403)", async () => {
    const statusRes = await apiAs(U.s1.cookie)
      .patch(`/api/tickets/${t1.id}/status`)
      .send({ status: "closed" });
    expect(statusRes.status).toBe(403);

    const assignRes = await apiAs(U.s1.cookie)
      .patch(`/api/tickets/${t1.id}/assign`)
      .send({ assignedTo: U.staff.profile.userId });
    expect(assignRes.status).toBe(403);

    const check = await apiAs(U.s1.cookie).get(`/api/tickets/${t1.id}`);
    expect(check.body.data.status).toBe("open");
    expect(check.body.data.assignedTo).toBeNull();
  });

  it("staff changes ticket status; invalid status → 422", async () => {
    const res = await apiAs(U.staff.cookie)
      .patch(`/api/tickets/${t1.id}/status`)
      .send({ status: "in_progress" });
    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe("in_progress");

    const bad = await apiAs(U.staff.cookie)
      .patch(`/api/tickets/${t1.id}/status`)
      .send({ status: "archived" });
    expect(bad.status).toBe(422);
  });

  it("assigns to a staff member and resolves their display name", async () => {
    const res = await apiAs(U.staff.cookie)
      .patch(`/api/tickets/${t1.id}/assign`)
      .send({ assignedTo: U.staff.profile.userId });
    expect(res.status).toBe(200);
    expect(res.body.data.assignedTo).toBe(U.staff.profile.userId);
    expect(res.body.data.assignee).toMatchObject({
      id: U.staff.profile.userId,
      name: "Staff User",
      email: "staff@nubt.test",
    });

    // The student sees who handles their ticket, too.
    const read = await apiAs(U.s1.cookie).get(`/api/tickets/${t1.id}`);
    expect(read.body.data.assignee.name).toBe("Staff User");
  });

  it("cannot assign to a non-staff user (422)", async () => {
    const res = await apiAs(U.staff.cookie)
      .patch(`/api/tickets/${t1.id}/assign`)
      .send({ assignedTo: U.s2.profile.userId });
    expect(res.status).toBe(422);
    expect(res.body.error.details.some((d) => d.path === "assignedTo")).toBe(true);
  });

  it("staff listing supports assignee and unassigned filters", async () => {
    const assigned = await apiAs(U.staff.cookie)
      .get(`/api/tickets?assignedTo=${U.staff.profile.userId}`);
    expect(assigned.status).toBe(200);
    expect(assigned.body.data.items.map((i) => i.id)).toContain(t1.id);

    const unassigned = await apiAs(U.staff.cookie).get("/api/tickets?unassigned=true");
    expect(unassigned.status).toBe(200);
    expect(unassigned.body.data.items.map((i) => i.id)).toContain(t2.id);
    expect(unassigned.body.data.items.map((i) => i.id)).not.toContain(t1.id);
  });

  it("closing a ticket freezes it against edits (409)", async () => {
    const close = await apiAs(U.staff.cookie)
      .patch(`/api/tickets/${t1.id}/status`)
      .send({ status: "closed" });
    expect(close.status).toBe(200);

    const edit = await apiAs(U.s1.cookie)
      .put(`/api/tickets/${t1.id}`)
      .send({ subject: "Late edit attempt on a closed ticket" });
    expect(edit.status).toBe(409);
  });

  it("rejects invalid pagination with 422", async () => {
    expect((await apiAs(U.s1.cookie).get("/api/tickets/my?page=0")).status).toBe(422);
    expect((await apiAs(U.s1.cookie).get("/api/tickets/my?limit=500")).status).toBe(422);
  });
});

// ---------------------------------------------------------------- conversations
describe("conversations & messages", () => {
  let c1;

  it("requires authentication (401)", async () => {
    const res = await anon().post("/api/conversations").send({});
    expect(res.status).toBe(401);
  });

  it("creates a conversation with sensible defaults", async () => {
    const res = await apiAs(U.s1.cookie).post("/api/conversations").send({});
    expect(res.status).toBe(201);
    expect(res.body.data.title).toBe("New conversation");
    expect(res.body.data.category).toBe("General");
    expect(res.body.data.messageCount).toBe(0);
    expect(res.body.data.preview).toBe("");
    c1 = res.body.data;
  });

  it("lists only the caller's conversations", async () => {
    const other = await apiAs(U.s2.cookie)
      .post("/api/conversations")
      .send({ title: "Other student chat" });
    expect(other.status).toBe(201);

    const mine = await apiAs(U.s1.cookie).get("/api/conversations");
    expect(mine.status).toBe(200);
    const ids = mine.body.data.items.map((i) => i.id);
    expect(ids).toContain(c1.id);
    expect(ids).not.toContain(other.body.data.id);

    const theirs = await apiAs(U.s2.cookie).get("/api/conversations");
    expect(theirs.body.data.items.map((i) => i.id)).toContain(other.body.data.id);
  });

  it("appends messages with the role forced to 'user' (no spoofing)", async () => {
    const res = await apiAs(U.s1.cookie)
      .post(`/api/conversations/${c1.id}/messages`)
      .send({ content: "How do I apply for a transcript?", role: "assistant" });
    expect(res.status).toBe(201);
    expect(res.body.data.role).toBe("user");
    expect(res.body.data.content).toBe("How do I apply for a transcript?");
  });

  it("returns messages chronologically and updates preview/count", async () => {
    await apiAs(U.s1.cookie)
      .post(`/api/conversations/${c1.id}/messages`)
      .send({ content: "Please advise on the exact process." });

    const msgs = await apiAs(U.s1.cookie).get(`/api/conversations/${c1.id}/messages`);
    expect(msgs.status).toBe(200);
    expect(msgs.body.data.items.map((m) => m.content)).toEqual([
      "How do I apply for a transcript?",
      "Please advise on the exact process.",
    ]);

    const conv = await apiAs(U.s1.cookie).get(`/api/conversations/${c1.id}`);
    expect(conv.body.data.messageCount).toBe(2);
    expect(conv.body.data.preview).toBe("Please advise on the exact process.");
  });

  it("rejects empty messages with 422", async () => {
    const res = await apiAs(U.s1.cookie)
      .post(`/api/conversations/${c1.id}/messages`)
      .send({ content: "   " });
    expect(res.status).toBe(422);
  });

  it("students get 404 for other students' conversations", async () => {
    expect(
      (await apiAs(U.s2.cookie).get(`/api/conversations/${c1.id}`)).status
    ).toBe(404);
    expect(
      (await apiAs(U.s2.cookie).get(`/api/conversations/${c1.id}/messages`)).status
    ).toBe(404);
    expect(
      (
        await apiAs(U.s2.cookie)
          .post(`/api/conversations/${c1.id}/messages`)
          .send({ content: "Injected message content." })
      ).status
    ).toBe(404);
  });

  it("staff can read but not modify a student's conversation", async () => {
    const read = await apiAs(U.staff.cookie).get(`/api/conversations/${c1.id}`);
    expect(read.status).toBe(200);

    const rename = await apiAs(U.staff.cookie)
      .put(`/api/conversations/${c1.id}`)
      .send({ title: "Staff rename attempt" });
    expect(rename.status).toBe(403);

    const del = await apiAs(U.staff.cookie).delete(`/api/conversations/${c1.id}`);
    expect(del.status).toBe(403);
  });

  it("owner can rename the conversation; bad ids → 422/404", async () => {
    // Empty PUT must fail validation instead of resetting to defaults.
    const empty = await apiAs(U.s1.cookie)
      .put(`/api/conversations/${c1.id}`)
      .send({});
    expect(empty.status).toBe(422);

    const res = await apiAs(U.s1.cookie)
      .put(`/api/conversations/${c1.id}`)
      .send({ title: "Transcript question", category: "Admissions" });
    expect(res.status).toBe(200);
    expect(res.body.data.title).toBe("Transcript question");
    expect(res.body.data.category).toBe("Admissions");

    expect(
      (await apiAs(U.s1.cookie).get("/api/conversations/nope")).status
    ).toBe(422);
    expect(
      (
        await apiAs(U.s1.cookie).get(
          `/api/conversations/${new ObjectId().toString()}`
        )
      ).status
    ).toBe(404);
  });

  it("deleting a conversation cascades to its messages", async () => {
    const res = await apiAs(U.s1.cookie).delete(`/api/conversations/${c1.id}`);
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ id: c1.id, deleted: true });

    expect(
      (await apiAs(U.s1.cookie).get(`/api/conversations/${c1.id}`)).status
    ).toBe(404);

    const left = await getDb()
      .collection("messages")
      .countDocuments({ conversationId: c1.id });
    expect(left).toBe(0);
  });
});

// ---------------------------------------------------------------- feedback
describe("feedback", () => {
  it("requires authentication (401)", async () => {
    expect((await anon().post("/api/feedback").send({ rating: 5 })).status).toBe(401);
    expect((await anon().get("/api/feedback/my")).status).toBe(401);
  });

  it("a student submits feedback with a valid rating", async () => {
    const res = await apiAs(U.s1.cookie).post("/api/feedback").send({
      rating: 5,
      comment: "Resolved very quickly, thank you!",
      ticketId: null,
    });
    expect(res.status).toBe(201);
    expect(res.body.data.rating).toBe(5);
    expect(res.body.data.ticketId).toBeNull();
  });

  it("rejects out-of-range or malformed ratings with 422", async () => {
    expect(
      (await apiAs(U.s1.cookie).post("/api/feedback").send({ rating: 6 })).status
    ).toBe(422);
    expect(
      (await apiAs(U.s1.cookie).post("/api/feedback").send({ rating: 0 })).status
    ).toBe(422);
    expect(
      (await apiAs(U.s1.cookie).post("/api/feedback").send({ rating: "abc" })).status
    ).toBe(422);
  });

  it("cannot reference another student's ticket (404)", async () => {
    const res = await apiAs(U.s2.cookie).post("/api/feedback").send({
      rating: 4,
      ticketId: t1.id,
    });
    expect(res.status).toBe(404);
  });

  it("can reference one's own ticket", async () => {
    const res = await apiAs(U.s1.cookie).post("/api/feedback").send({
      rating: 4,
      comment: "Good support overall.",
      ticketId: t1.id,
    });
    expect(res.status).toBe(201);
    expect(res.body.data.ticketId).toBe(t1.id);
  });

  it("GET /api/feedback/my returns only the caller's feedback", async () => {
    const mine = await apiAs(U.s1.cookie).get("/api/feedback/my");
    expect(mine.status).toBe(200);
    expect(mine.body.data.items.length).toBeGreaterThanOrEqual(2);

    const theirs = await apiAs(U.s2.cookie).get("/api/feedback/my");
    expect(theirs.status).toBe(200);
    expect(theirs.body.data.items.length).toBe(0);
  });
});

// ---------------------------------------------------------------- security
describe("security & error handling", () => {
  it("GET /api/health is public and reports DB status without internals", async () => {
    const res = await anon().get("/api/health");
    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe("ok");
    expect(res.body.data.database).toBe("connected");
    expect(res.body.data).not.toHaveProperty("uri");
    expect(res.body.data).not.toHaveProperty("connectionString");
  });

  it("unknown routes → 404 envelope", async () => {
    const res = await anon().get("/api/definitely-not-a-route");
    expect(res.status).toBe(404);
    expect(res.body.success).toBe(false);
    expect(res.body.error.message).toContain("Route not found");
  });

  it("malformed JSON → 400", async () => {
    const res = await anon()
      .post("/api/tickets")
      .set("Content-Type", "application/json")
      .send('{"subject": ');
    expect(res.status).toBe(400);
    expect(res.body.error.message).toBe("Invalid JSON in request body");
  });

  it("oversized request bodies → 413", async () => {
    const big = "x".repeat(150 * 1024);
    const res = await apiAs(U.s1.cookie)
      .post("/api/tickets")
      .send({ subject: big });
    expect(res.status).toBe(413);
  });

  it("does not expose x-powered-by", async () => {
    const res = await anon().get("/api/health");
    expect(res.headers["x-powered-by"]).toBeUndefined();
  });

  it("CORS allows only the configured CLIENT_URL origin", async () => {
    const allowed = await anon().raw.get("/api/health").set("Origin", ORIGIN);
    expect(allowed.headers["access-control-allow-origin"]).toBe(ORIGIN);
    expect(allowed.headers["access-control-allow-credentials"]).toBe("true");

    const denied = await anon()
      .raw.get("/api/health")
      .set("Origin", "http://evil.example");
    expect(denied.headers["access-control-allow-origin"]).toBeUndefined();
    expect(denied.headers["access-control-allow-credentials"]).toBeUndefined();
  });

  it("CORS preflight succeeds for the allowed origin", async () => {
    const res = await anon()
      .raw.options("/api/tickets")
      .set("Origin", ORIGIN)
      .set("Access-Control-Request-Method", "POST")
      .set("Access-Control-Request-Headers", "content-type");
    expect([200, 204]).toContain(res.status);
    expect(res.headers["access-control-allow-origin"]).toBe(ORIGIN);
    expect(res.headers["access-control-allow-credentials"]).toBe("true");
  });

  it("never leaks the Better Auth secret in responses", async () => {
    const secret = process.env.BETTER_AUTH_SECRET;
    expect(secret && secret.length).toBeGreaterThan(10);

    const missing = await anon().get("/api/definitely-not-a-route");
    const unauthorized = await anon().get("/api/tickets");
    for (const res of [missing, unauthorized]) {
      expect(JSON.stringify(res.body)).not.toContain(secret);
    }
  });

  it("hides internal error details when NODE_ENV=production", async () => {
    const prev = process.env.NODE_ENV;
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      process.env.NODE_ENV = "production";
      const prodRes = makeRes();
      errorHandler(
        new Error("super-secret internal detail"),
        { method: "GET", path: "/boom" },
        prodRes,
        () => {}
      );
      expect(prodRes.statusCode).toBe(500);
      expect(prodRes.body.error.message).toBe("Internal server error");
      expect(JSON.stringify(prodRes.body)).not.toContain(
        "super-secret internal detail"
      );

      process.env.NODE_ENV = "development";
      const devRes = makeRes();
      errorHandler(
        new Error("visible dev detail"),
        { method: "GET", path: "/boom" },
        devRes,
        () => {}
      );
      expect(devRes.statusCode).toBe(500);
      expect(devRes.body.error.message).toBe("visible dev detail");
    } finally {
      process.env.NODE_ENV = prev;
      spy.mockRestore();
    }
  });

  it("maps MongoDB duplicate-key errors to 409", async () => {
    const now = new Date();
    const base = {
      ticketNumber: "TK-000000-DUPDUP",
      userId: U.s1.profile.userId,
      subject: "Duplicate key test ticket subject",
      description: "A description long enough for the collection validator.",
      category: "Other",
      status: "open",
      priority: "low",
      assignedTo: null,
      resolutionNote: null,
      createdAt: now,
      updatedAt: now,
    };

    let dupErr = null;
    try {
      await getDb().collection("tickets").insertOne({ ...base });
      await getDb().collection("tickets").insertOne({ ...base }); // clashes
    } catch (err) {
      dupErr = err;
    }
    expect(dupErr?.code).toBe(11000);

    const res = makeRes();
    errorHandler(dupErr, { method: "POST", path: "/api/tickets" }, res, () => {});
    expect(res.statusCode).toBe(409);
    expect(res.body.error.message).toContain("already exists");

    await getDb().collection("tickets").deleteMany({ ticketNumber: base.ticketNumber });
  });
});
