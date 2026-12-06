import { ObjectId } from "mongodb";
import { ok } from "../utils/response.js";
import { getDb } from "../config/db.js";
import { ApiError } from "../middleware/apiError.js";

function toFeedbackDto(doc) {
  return {
    id: doc._id.toString(),
    rating: doc.rating,
    comment: doc.comment || "",
    ticketId: doc.ticketId ?? null,
    createdAt: doc.createdAt,
  };
}

/**
 * POST /api/feedback — any authenticated user rates the service.
 * If ticketId is given it must exist and belong to the caller (students never
 * submit feedback against someone else's ticket).
 */
export async function createFeedback(req, res) {
  const db = getDb();
  const { rating, comment, ticketId } = req.body;

  if (ticketId) {
    const ticket = await db
      .collection("tickets")
      .findOne({ _id: new ObjectId(ticketId) });
    if (!ticket) throw new ApiError(404, "Referenced ticket not found");
    const isStaff = ["staff", "admin"].includes(req.profile?.role);
    if (!isStaff && ticket.userId !== req.user.id) {
      throw new ApiError(404, "Referenced ticket not found");
    }
  }

  const doc = {
    userId: req.user.id,
    rating,
    comment,
    ticketId: ticketId ?? null,
    createdAt: new Date(),
  };
  const result = await db.collection("feedback").insertOne(doc);
  return ok(res, toFeedbackDto({ ...doc, _id: result.insertedId }), 201);
}

/** GET /api/feedback/my — the caller's own feedback only. */
export async function listMyFeedback(req, res) {
  const { page, limit } = req.query;
  const filter = { userId: req.user.id };
  const collection = getDb().collection("feedback");
  const [items, total] = await Promise.all([
    collection
      .find(filter)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .toArray(),
    collection.countDocuments(filter),
  ]);
  return ok(res, {
    items: items.map(toFeedbackDto),
    page,
    limit,
    total,
    totalPages: Math.ceil(total / limit) || 1,
  });
}
