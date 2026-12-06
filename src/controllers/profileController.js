import { ok } from "../utils/response.js";
import { getDb } from "../config/db.js";
import { ApiError } from "../middleware/apiError.js";

function toProfileDto(profile, emailVerified) {
  return {
    id: profile._id.toString(),
    userId: profile.userId,
    name: profile.name,
    email: profile.email,
    role: profile.role,
    department: profile.department || "",
    semester: profile.semester || "",
    studentId: profile.studentId || "",
    phone: profile.phone || "",
    bio: profile.bio || "",
    emailVerified: Boolean(emailVerified),
    createdAt: profile.createdAt,
    updatedAt: profile.updatedAt,
  };
}

/**
 * GET /api/profile — the authenticated user's profile.
 * `profile` is ensured by requireAuth, so it always exists here.
 */
export function getProfile(req, res) {
  return ok(res, toProfileDto(req.profile, req.user.emailVerified));
}

/**
 * PUT /api/profile — update own profile fields.
 * Only whitelisted fields from the Zod schema are applied; `role` and `email`
 * are never accepted from the client (no self-promotion).
 */
export async function updateProfile(req, res) {
  const updates = { ...req.body, updatedAt: new Date() };
  delete updates.role;
  delete updates.email;
  delete updates.userId;

  const result = await getDb()
    .collection("studentProfiles")
    .findOneAndUpdate(
      { userId: req.user.id },
      { $set: updates },
      { returnDocument: "after" }
    );

  if (!result) throw new ApiError(404, "Profile not found");
  return ok(res, toProfileDto(result, req.user.emailVerified));
}
