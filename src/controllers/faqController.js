import { ObjectId } from "mongodb";
import { ok } from "../utils/response.js";
import { getDb } from "../config/db.js";
import { ApiError } from "../middleware/apiError.js";
import { escapeRegex } from "../validators/common.js";

function toFaqDto(doc) {
  return {
    id: doc._id.toString(),
    question: doc.question,
    answer: doc.answer,
    category: doc.category,
    published: doc.published !== false,
    views: doc.views || 0,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

/**
 * GET /api/faqs — public list of published FAQs.
 * Staff/admin can pass ?published=true|false to filter; others only ever see
 * published entries.
 */
export async function listFaqs(req, res) {
  const { category, search, published, page, limit } = req.query;
  const isStaff = ["staff", "admin"].includes(req.profile?.role);

  const filter = {};
  if (category) filter.category = category;
  if (isStaff && published !== undefined) {
    filter.published = published === "true";
  } else {
    filter.published = true;
  }
  if (search) {
    const rx = new RegExp(escapeRegex(search), "i");
    filter.$or = [{ question: rx }, { answer: rx }];
  }

  const collection = getDb().collection("faqs");
  const [items, total] = await Promise.all([
    collection
      .find(filter)
      .sort({ updatedAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .toArray(),
    collection.countDocuments(filter),
  ]);

  return ok(res, {
    items: items.map(toFaqDto),
    page,
    limit,
    total,
    totalPages: Math.ceil(total / limit) || 1,
  });
}

/** GET /api/faqs/:id — public read of a published FAQ (increments views). */
export async function getFaq(req, res) {
  const _id = new ObjectId(req.params.id);
  const isStaff = ["staff", "admin"].includes(req.profile?.role);
  const filter = isStaff ? { _id } : { _id, published: true };

  // Views only — do not touch updatedAt so list ordering stays meaningful.
  const doc = await getDb()
    .collection("faqs")
    .findOneAndUpdate(filter, { $inc: { views: 1 } }, { returnDocument: "after" });
  if (!doc) throw new ApiError(404, "FAQ not found");
  return ok(res, toFaqDto(doc));
}

/** POST /api/faqs — staff/admin only. */
export async function createFaq(req, res) {
  const now = new Date();
  const doc = {
    question: req.body.question,
    answer: req.body.answer,
    category: req.body.category,
    published: req.body.published !== false,
    views: 0,
    createdAt: now,
    updatedAt: now,
  };
  const result = await getDb().collection("faqs").insertOne(doc);
  return ok(res, toFaqDto({ ...doc, _id: result.insertedId }), 201);
}

/** PUT /api/faqs/:id — staff/admin only, partial update. */
export async function updateFaq(req, res) {
  const _id = new ObjectId(req.params.id);
  const updates = { ...req.body, updatedAt: new Date() };

  const doc = await getDb()
    .collection("faqs")
    .findOneAndUpdate({ _id }, { $set: updates }, { returnDocument: "after" });
  if (!doc) throw new ApiError(404, "FAQ not found");
  return ok(res, toFaqDto(doc));
}

/** DELETE /api/faqs/:id — staff/admin only. */
export async function deleteFaq(req, res) {
  const _id = new ObjectId(req.params.id);
  const result = await getDb().collection("faqs").deleteOne({ _id });
  if (result.deletedCount === 0) throw new ApiError(404, "FAQ not found");
  return ok(res, { id: req.params.id, deleted: true });
}
