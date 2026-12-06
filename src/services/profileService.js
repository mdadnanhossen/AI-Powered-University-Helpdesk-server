import { getDb } from "../config/db.js";
import { env } from "../config/env.js";
import { ApiError } from "../middleware/apiError.js";

const ROLES = ["student", "staff", "admin"];

/**
 * Roles live server-side in `studentProfiles` (the Better Auth user doc has no
 * role field). Default role is `student`; emails listed in ADMIN_EMAILS are
 * bootstrapped as `admin` the first time their profile is created. Clients can
 * never send a role — there is no self-promotion path in the API.
 */
export function defaultRoleFor(email) {
  const normalized = (email || "").toLowerCase();
  return env.adminEmails.includes(normalized) ? "admin" : "student";
}

/** Fetch the profile for a Better Auth user id, or null. */
export async function getProfileByUserId(userId) {
  return getDb().collection("studentProfiles").findOne({ userId });
}

/**
 * Get-or-create the profile for an authenticated user. Creates it on first
 * request with the server-determined default role.
 */
export async function ensureProfile(user) {
  const collection = getDb().collection("studentProfiles");
  const existing = await collection.findOne({ userId: user.id });
  if (existing) return existing;

  const now = new Date();
  const profile = {
    userId: user.id,
    name: user.name || "",
    email: (user.email || "").toLowerCase(),
    role: defaultRoleFor(user.email),
    department: "",
    semester: "",
    studentId: "",
    phone: "",
    bio: "",
    createdAt: now,
    updatedAt: now,
  };
  try {
    await collection.insertOne(profile);
    return profile;
  } catch (err) {
    // Concurrent first request — another writer created it; re-read.
    if (err?.code === 11000) {
      const raced = await collection.findOne({ userId: user.id });
      if (raced) return raced;
    }
    throw err;
  }
}

/** Reject unless req.profile exists and has one of the allowed roles. */
export function requireRole(...allowed) {
  return (req, res, next) => {
    const role = req.profile?.role;
    if (!role || !allowed.includes(role)) {
      return next(new ApiError(403, "You do not have permission to perform this action"));
    }
    return next();
  };
}
