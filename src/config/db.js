import { MongoClient } from "mongodb";
import { env } from "./env.js";

/**
 * Shared MongoDB connection used by both the app's own collections and the
 * Better Auth adapter (same DB_URI + DB_NAME as the Next.js client).
 *
 * The client is created lazily — MongoClient does not open sockets until the
 * first operation, so importing modules (e.g. the Better Auth instance) is
 * safe before connectToMongoDB() runs. connectToMongoDB() still connects
 * eagerly so startup fails fast if the URI is wrong.
 */
let client = null;
let db = null;

function ensureClient() {
  if (!db) {
    client = new MongoClient(env.dbUri);
    db = client.db(env.dbName);
  }
  return db;
}

export async function connectToMongoDB() {
  ensureClient();
  await client.connect();
  console.log(`MongoDB connected (database: ${env.dbName})`);
  return db;
}

export function getDb() {
  return ensureClient();
}

export function getClient() {
  ensureClient();
  return client;
}

export async function disconnectFromMongoDB() {
  if (client) {
    await client.close();
    client = null;
    db = null;
    console.log("MongoDB connection closed.");
  }
}

/** Lightweight readiness probe for the health endpoint. */
export async function pingDb() {
  if (!db) return false;
  try {
    await db.command({ ping: 1 });
    return true;
  } catch {
    return false;
  }
}
