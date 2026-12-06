import { z } from "zod";

/** MongoDB ObjectId as a string. */
export const objectId = z
  .string()
  .regex(/^[0-9a-fA-F]{24}$/, "must be a valid 24-character hex id");

/** Coerces query-string values ("2") to numbers with bounds. */
export const intParam = (min, max) =>
  z.coerce.number().int().min(min).max(max);

/** Trimmed non-empty string with length limits. */
export const trimmedString = (min, max) =>
  z.string().trim().min(min).max(max);

/** Case-insensitive search term (safe: escaped before use in regex queries). */
export const searchTerm = z.string().trim().min(1).max(100);

/** Escape user input before building a $regex pattern (prevents ReDoS/injection). */
export function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
