import { ObjectId } from "mongodb";
import { ok } from "../utils/response.js";
import { getDb } from "../config/db.js";
import { ApiError } from "../middleware/apiError.js";
import { escapeRegex } from "../validators/common.js";

const DEFAULT_PAGE = 1;
const DEFAULT_LIMIT = 20;

function toTicketDto(doc, requester) {
  return {
    id: doc._id.toString(),
    ticketNumber: doc.ticketNumber,
    subject: doc.subject,
    description: doc.description,
    category: doc.category,
    status: doc.status,
    priority: doc.priority,
    assignedTo: doc.assignedTo ?? null,
    resolutionNote: doc.resolutionNote ?? null,
    studentName: doc.studentName ?? requester?.name ?? "",
    studentId: doc.studentId ?? "",
    department: doc.department ?? "",
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

/**
 * Shape for the `assignee` field returned with every ticket: resolved
 * profile when known, the raw id when the profile is missing, null when
 * the ticket is unassigned.
 */
function assigneeDto(profile, assignedTo) {
  if (!assignedTo) return null;
  if (profile) {
    return { id: profile.userId, name: profile.name, email: profile.email };
  }
  return { id: assignedTo, name: null, email: null };
}

async function resolveAssignee(assignedTo) {
  if (!assignedTo) return null;
  const profile = await getDb()
    .collection("studentProfiles")
    .findOne({ userId: assignedTo });
  return assigneeDto(profile, assignedTo);
}

/** DTO + resolved assignee, used by every single-ticket response. */
async function toFullTicketDto(doc, requester) {
  return {
    ...toTicketDto(doc, requester),
    assignee: await resolveAssignee(doc.assignedTo),
  };
}

/** Human-readable, collision-resistant ticket number: TK-YYMMDD-XXXXXX */
async function generateTicketNumber(collection) {
  const now = new Date();
  const yy = String(now.getFullYear()).slice(2);
  const mm = String(now.getMonth() + 1).padStart(2, "0");
  const dd = String(now.getDate()).padStart(2, "0");
  for (let attempt = 0; attempt < 5; attempt++) {
    const rand = Math.random().toString(36).slice(2, 8).toUpperCase();
    const candidate = `TK-${yy}${mm}${dd}-${rand}`;
    const clash = await collection.findOne({ ticketNumber: candidate });
    if (!clash) return candidate;
  }
  throw new ApiError(500, "Could not allocate a ticket number, please retry");
}

function buildListFilter(query, { userId } = {}) {
  const filter = {};
  // Students only ever see their own tickets — enforced server-side.
  // Staff listings pass no userId, so no userId constraint is applied.
  if (userId !== undefined) filter.userId = userId;
  if (query.status) filter.status = query.status;
  if (query.category) filter.category = query.category;
  if (query.priority) filter.priority = query.priority;
  if (query.assignedTo) filter.assignedTo = query.assignedTo;
  if (query.unassigned === "true") filter.assignedTo = null;
  if (query.search) {
    const rx = new RegExp(escapeRegex(query.search), "i");
    filter.$or = [{ subject: rx }, { ticketNumber: rx }, { description: rx }];
  }
  return filter;
}

async function listTicketsFor(req, res, { isStaff }) {
  const { page = DEFAULT_PAGE, limit = DEFAULT_LIMIT } = req.query;
  // Staff listing (GET /api/tickets) omits userId unless explicitly scoped;
  // "my" listing always scopes to the caller.
  const filter = isStaff
    ? buildListFilter(req.query, {})
    : buildListFilter(req.query, { userId: req.user.id });

  const collection = getDb().collection("tickets");
  const [items, total] = await Promise.all([
    collection
      .find(filter)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .toArray(),
    collection.countDocuments(filter),
  ]);

  // Resolve assignee display names in one query.
  const assigneeIds = [
    ...new Set(
      items
        .map((d) => d.assignedTo)
        .filter((v) => v)
    ),
  ];
  const assignees = assigneeIds.length
    ? await getDb()
        .collection("studentProfiles")
        .find({ userId: { $in: assigneeIds } })
        .toArray()
    : [];
  const byUserId = new Map(assignees.map((a) => [a.userId, a]));

  const dtos = items.map((doc) => ({
    ...toTicketDto(doc),
    assignee: assigneeDto(
      doc.assignedTo ? byUserId.get(doc.assignedTo) : null,
      doc.assignedTo
    ),
  }));

  return ok(res, {
    items: dtos,
    page,
    limit,
    total,
    totalPages: Math.ceil(total / limit) || 1,
  });
}

/** GET /api/tickets/my — own tickets (any role). */
export function listMyTickets(req, res) {
  return listTicketsFor(req, res, { isStaff: false });
}

/** GET /api/tickets — staff/admin full list with filters. */
export function listAllTickets(req, res) {
  return listTicketsFor(req, res, { isStaff: true });
}

/** GET /api/tickets/:id — owner or staff/admin. */
export async function getTicket(req, res) {
  const _id = new ObjectId(req.params.id);
  const collection = getDb().collection("tickets");
  const doc = await collection.findOne({ _id });
  if (!doc) throw new ApiError(404, "Ticket not found");

  const isStaff = ["staff", "admin"].includes(req.profile?.role);
  if (!isStaff && doc.userId !== req.user.id) {
    // 404 (not 403) so students cannot probe other users' ticket ids.
    throw new ApiError(404, "Ticket not found");
  }
  return ok(res, await toFullTicketDto(doc, req.profile));
}

/** POST /api/tickets — any authenticated user creates their own ticket. */
export async function createTicket(req, res) {
  const collection = getDb().collection("tickets");
  const now = new Date();
  const doc = {
    ticketNumber: await generateTicketNumber(collection),
    userId: req.user.id,
    subject: req.body.subject,
    description: req.body.description,
    category: req.body.category,
    status: "open",
    priority: req.body.priority ?? "medium",
    assignedTo: null,
    resolutionNote: null,
    studentName: req.profile?.name || req.user.name || "",
    studentId: req.profile?.studentId || "",
    department: req.profile?.department || "",
    createdAt: now,
    updatedAt: now,
  };
  const result = await collection.insertOne(doc);
  return ok(
    res,
    await toFullTicketDto({ ...doc, _id: result.insertedId }, req.profile),
    201
  );
}

/** PUT /api/tickets/:id — owner edits content while ticket is open. */
export async function updateTicket(req, res) {
  const _id = new ObjectId(req.params.id);
  const collection = getDb().collection("tickets");
  const doc = await collection.findOne({ _id });
  if (!doc) throw new ApiError(404, "Ticket not found");

  const isStaff = ["staff", "admin"].includes(req.profile?.role);
  if (!isStaff && doc.userId !== req.user.id) {
    throw new ApiError(404, "Ticket not found");
  }
  if (doc.status === "closed") {
    throw new ApiError(409, "Closed tickets cannot be edited");
  }

  const allowed = ["subject", "description", "category", "priority"];
  const updates = { updatedAt: new Date() };
  for (const key of allowed) {
    if (req.body[key] !== undefined) updates[key] = req.body[key];
  }

  const updated = await collection.findOneAndUpdate(
    { _id },
    { $set: updates },
    { returnDocument: "after" }
  );
  return ok(res, await toFullTicketDto(updated, req.profile));
}

/** PATCH /api/tickets/:id/status — staff/admin only. */
export async function updateTicketStatus(req, res) {
  const _id = new ObjectId(req.params.id);
  const { status } = req.body;
  const collection = getDb().collection("tickets");
  const doc = await collection.findOne({ _id });
  if (!doc) throw new ApiError(404, "Ticket not found");

  const updates = { status, updatedAt: new Date() };
  if (status === "closed" || status === "resolved") {
    updates.resolvedAt = new Date();
  }

  const updated = await collection.findOneAndUpdate(
    { _id },
    { $set: updates },
    { returnDocument: "after" }
  );
  return ok(res, await toFullTicketDto(updated, req.profile));
}

/** PATCH /api/tickets/:id/assign — staff/admin only; null unassigns. */
export async function assignTicket(req, res) {
  const _id = new ObjectId(req.params.id);
  const { assignedTo } = req.body;
  const db = getDb();
  const collection = db.collection("tickets");
  const doc = await collection.findOne({ _id });
  if (!doc) throw new ApiError(404, "Ticket not found");

  if (assignedTo) {
    // Assignee must be an existing staff/admin — never trust the body alone.
    const assignee = await db
      .collection("studentProfiles")
      .findOne({ userId: assignedTo });
    if (!assignee || !["staff", "admin"].includes(assignee.role)) {
      throw new ApiError(422, "Assignee must be a staff or admin user", [
        { path: "assignedTo", message: "no staff/admin profile with that userId" },
      ]);
    }
  }

  const updated = await collection.findOneAndUpdate(
    { _id },
    { $set: { assignedTo: assignedTo ?? null, updatedAt: new Date() } },
    { returnDocument: "after" }
  );
  return ok(res, await toFullTicketDto(updated, req.profile));
}
