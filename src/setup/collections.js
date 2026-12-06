import { getDb } from "../config/db.js";

/**
 * Creates app collections (idempotent) with $jsonSchema validators and
 * indexes. Never touches Better Auth's user/session/account/verification
 * collections or the legacy empty `users` collection.
 */
export async function ensureCollections() {
  const db = getDb();

  const defs = [
    {
      name: "studentProfiles",
      validator: {
        $jsonSchema: {
          bsonType: "object",
          required: ["userId", "email", "role", "createdAt"],
          properties: {
            userId: { bsonType: "string" },
            name: { bsonType: "string" },
            email: { bsonType: "string" },
            role: { enum: ["student", "staff", "admin"] },
            department: { bsonType: "string" },
            semester: { bsonType: "string" },
            studentId: { bsonType: "string" },
            phone: { bsonType: "string" },
            bio: { bsonType: "string" },
            createdAt: { bsonType: "date" },
            updatedAt: { bsonType: "date" },
          },
        },
      },
      indexes: [
        { key: { userId: 1 }, options: { unique: true, name: "uniq_studentProfiles_userId" } },
        { key: { email: 1 }, options: { name: "idx_studentProfiles_email" } },
        { key: { role: 1 }, options: { name: "idx_studentProfiles_role" } },
      ],
    },
    {
      name: "tickets",
      validator: {
        $jsonSchema: {
          bsonType: "object",
          required: ["ticketNumber", "userId", "subject", "status", "priority", "createdAt"],
          properties: {
            ticketNumber: { bsonType: "string" },
            userId: { bsonType: "string" },
            subject: { bsonType: "string" },
            description: { bsonType: "string" },
            category: { bsonType: "string" },
            status: { enum: ["open", "in_progress", "resolved", "closed"] },
            priority: { enum: ["low", "medium", "high", "urgent"] },
            assignedTo: { bsonType: ["string", "null"] },
            resolutionNote: { bsonType: ["string", "null"] },
            createdAt: { bsonType: "date" },
            updatedAt: { bsonType: "date" },
          },
        },
      },
      indexes: [
        { key: { ticketNumber: 1 }, options: { unique: true, name: "uniq_tickets_ticketNumber" } },
        { key: { userId: 1, createdAt: -1 }, options: { name: "idx_tickets_userId_createdAt" } },
        { key: { status: 1, createdAt: -1 }, options: { name: "idx_tickets_status_createdAt" } },
        { key: { assignedTo: 1, status: 1 }, options: { name: "idx_tickets_assignedTo_status" } },
        { key: { category: 1 }, options: { name: "idx_tickets_category" } },
      ],
    },
    {
      name: "faqs",
      validator: {
        $jsonSchema: {
          bsonType: "object",
          required: ["question", "answer", "category", "createdAt"],
          properties: {
            question: { bsonType: "string" },
            answer: { bsonType: "string" },
            category: { bsonType: "string" },
            published: { bsonType: "bool" },
            views: { bsonType: "int" },
            createdAt: { bsonType: "date" },
            updatedAt: { bsonType: "date" },
          },
        },
      },
      indexes: [
        { key: { category: 1, published: -1 }, options: { name: "idx_faqs_category_published" } },
        { key: { question: "text", answer: "text" }, options: { name: "fts_faqs_question_answer" } },
      ],
    },
    {
      name: "conversations",
      validator: {
        $jsonSchema: {
          bsonType: "object",
          required: ["userId", "title", "createdAt"],
          properties: {
            userId: { bsonType: "string" },
            title: { bsonType: "string" },
            category: { bsonType: "string" },
            createdAt: { bsonType: "date" },
            updatedAt: { bsonType: "date" },
          },
        },
      },
      indexes: [
        { key: { userId: 1, updatedAt: -1 }, options: { name: "idx_conversations_userId_updatedAt" } },
      ],
    },
    {
      name: "messages",
      validator: {
        $jsonSchema: {
          bsonType: "object",
          required: ["conversationId", "role", "content", "createdAt"],
          properties: {
            conversationId: { bsonType: "string" },
            role: { enum: ["user", "assistant"] },
            content: { bsonType: "string" },
            createdAt: { bsonType: "date" },
          },
        },
      },
      indexes: [
        {
          key: { conversationId: 1, createdAt: 1 },
          options: { name: "idx_messages_conversationId_createdAt" },
        },
      ],
    },
    {
      name: "feedback",
      validator: {
        $jsonSchema: {
          bsonType: "object",
          required: ["userId", "rating", "createdAt"],
          properties: {
            userId: { bsonType: "string" },
            rating: { bsonType: "int" },
            comment: { bsonType: "string" },
            ticketId: { bsonType: ["string", "null"] },
            createdAt: { bsonType: "date" },
          },
        },
      },
      indexes: [
        { key: { userId: 1, createdAt: -1 }, options: { name: "idx_feedback_userId_createdAt" } },
        { key: { ticketId: 1 }, options: { sparse: true, name: "idx_feedback_ticketId" } },
      ],
    },
  ];

  const existing = new Set((await db.listCollections().toArray()).map((c) => c.name));

  for (const def of defs) {
    if (!existing.has(def.name)) {
      try {
        await db.createCollection(def.name, { validator: def.validator, validationLevel: "moderate" });
        console.log(`Created collection: ${def.name}`);
      } catch (err) {
        if (err?.code !== 48) throw err; // 48 = already exists (race)
      }
    }
    for (const idx of def.indexes) {
      try {
        await db.collection(def.name).createIndex(idx.key, idx.options);
      } catch (err) {
        // Index name conflicts with different options are non-fatal at boot.
        if (err?.code !== 85 && err?.code !== 86) throw err;
      }
    }
  }

  console.log("Collections and indexes ready.");
}
