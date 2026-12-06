import { ObjectId } from "mongodb";
import { ok } from "../utils/response.js";
import { getDb } from "../config/db.js";
import { ApiError } from "../middleware/apiError.js";

function toConversationDto(doc, lastMessage) {
  return {
    id: doc._id.toString(),
    title: doc.title,
    category: doc.category || "General",
    preview: lastMessage ? lastMessage.content.slice(0, 120) : doc.preview || "",
    messageCount: doc.messageCount || 0,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

function toMessageDto(doc) {
  return {
    id: doc._id.toString(),
    conversationId: doc.conversationId,
    role: doc.role,
    content: doc.content,
    createdAt: doc.createdAt,
  };
}

/** Ownership check shared by conversation routes (students only see own). */
async function getOwnedConversation(req, { forUpdate = false } = {}) {
  const _id = new ObjectId(req.params.id);
  const doc = await getDb().collection("conversations").findOne({ _id });
  if (!doc) throw new ApiError(404, "Conversation not found");

  const isStaff = ["staff", "admin"].includes(req.profile?.role);
  if (!isStaff && doc.userId !== req.user.id) {
    throw new ApiError(404, "Conversation not found");
  }
  if (forUpdate && doc.userId !== req.user.id) {
    // Staff may read but not modify another user's conversation.
    throw new ApiError(403, "Only the conversation owner can modify it");
  }
  return doc;
}

/** GET /api/conversations — own conversations, newest activity first. */
export async function listConversations(req, res) {
  const { page, limit } = req.query;
  const filter = { userId: req.user.id };
  const collection = getDb().collection("conversations");
  const [items, total] = await Promise.all([
    collection
      .find(filter)
      .sort({ updatedAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .toArray(),
    collection.countDocuments(filter),
  ]);

  const messages = getDb().collection("messages");
  const withPreview = await Promise.all(
    items.map(async (doc) => {
      const last = await messages
        .find({ conversationId: doc._id.toString() })
        .sort({ createdAt: -1 })
        .limit(1)
        .toArray();
      return toConversationDto(doc, last[0]);
    })
  );

  return ok(res, {
    items: withPreview,
    page,
    limit,
    total,
    totalPages: Math.ceil(total / limit) || 1,
  });
}

/** POST /api/conversations — create a conversation for the caller. */
export async function createConversation(req, res) {
  const now = new Date();
  const doc = {
    userId: req.user.id,
    title: req.body.title,
    category: req.body.category,
    preview: "",
    messageCount: 0,
    createdAt: now,
    updatedAt: now,
  };
  const result = await getDb().collection("conversations").insertOne(doc);
  return ok(res, toConversationDto({ ...doc, _id: result.insertedId }), 201);
}

/** GET /api/conversations/:id — owner or staff/admin. */
export async function getConversation(req, res) {
  const doc = await getOwnedConversation(req);
  const last = await getDb()
    .collection("messages")
    .find({ conversationId: doc._id.toString() })
    .sort({ createdAt: -1 })
    .limit(1)
    .toArray();
  return ok(res, toConversationDto(doc, last[0]));
}

/** PUT /api/conversations/:id — owner only (title/category). */
export async function updateConversation(req, res) {
  const doc = await getOwnedConversation(req, { forUpdate: true });
  const updates = { updatedAt: new Date() };
  if (req.body.title !== undefined) updates.title = req.body.title;
  if (req.body.category !== undefined) updates.category = req.body.category;

  const updated = await getDb()
    .collection("conversations")
    .findOneAndUpdate(
      { _id: doc._id },
      { $set: updates },
      { returnDocument: "after" }
    );
  return ok(res, toConversationDto(updated));
}

/** DELETE /api/conversations/:id — owner only; cascades to messages. */
export async function deleteConversation(req, res) {
  const doc = await getOwnedConversation(req, { forUpdate: true });
  const db = getDb();
  const id = doc._id.toString();
  await Promise.all([
    db.collection("conversations").deleteOne({ _id: doc._id }),
    db.collection("messages").deleteMany({ conversationId: id }),
  ]);
  return ok(res, { id, deleted: true });
}

/** GET /api/conversations/:id/messages — chronological, paginated. */
export async function listMessages(req, res) {
  const doc = await getOwnedConversation(req);
  const { page, limit } = req.query;
  const filter = { conversationId: doc._id.toString() };
  const collection = getDb().collection("messages");
  const [items, total] = await Promise.all([
    collection
      .find(filter)
      .sort({ createdAt: 1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .toArray(),
    collection.countDocuments(filter),
  ]);
  return ok(res, {
    items: items.map(toMessageDto),
    page,
    limit,
    total,
    totalPages: Math.ceil(total / limit) || 1,
  });
}

/**
 * POST /api/conversations/:id/messages — append a user message.
 * The role is forced to "user" server-side; assistant replies are produced by
 * the AI pipeline (not this endpoint), so clients can never spoof them.
 */
export async function createMessage(req, res) {
  const doc = await getOwnedConversation(req, { forUpdate: true });
  const now = new Date();
  const message = {
    conversationId: doc._id.toString(),
    role: "user",
    content: req.body.content,
    createdAt: now,
  };

  const db = getDb();
  const result = await db.collection("messages").insertOne(message);
  await db.collection("conversations").updateOne(
    { _id: doc._id },
    {
      $set: {
        updatedAt: now,
        preview: req.body.content.slice(0, 120),
      },
      $inc: { messageCount: 1 },
    }
  );
  return ok(res, toMessageDto({ ...message, _id: result.insertedId }), 201);
}
