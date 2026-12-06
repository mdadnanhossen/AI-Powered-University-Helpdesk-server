import { ZodError } from "zod";
import { ApiError } from "./apiError.js";
import { fail } from "../utils/response.js";
import { env } from "../config/env.js";

/** 404 for any unmatched route. */
export function notFound(req, res) {
  fail(res, 404, `Route not found: ${req.method} ${req.path}`);
}

function formatZodError(err) {
  return err.issues.map((issue) => ({
    path: issue.path.join(".") || "(root)",
    message: issue.message,
  }));
}

/**
 * Centralized error handler. Maps known error types to 400/401/403/404/409/
 * 422/500, logs server-side, and never leaks stack traces in production.
 */
// eslint-disable-next-line no-unused-vars
export function errorHandler(err, req, res, next) {
  // Body parser / malformed JSON errors from express.json()
  if (err?.type === "entity.parse.failed") {
    return fail(res, 400, "Invalid JSON in request body");
  }
  if (err?.type === "entity.too.large") {
    return fail(res, 413, "Request body too large");
  }

  if (err instanceof ZodError) {
    return fail(res, 422, "Validation failed", formatZodError(err));
  }

  if (err instanceof ApiError) {
    if (err.statusCode >= 500) {
      console.error(`[ERROR] ${req.method} ${req.path}`, err);
    }
    return fail(res, err.statusCode, err.message, err.details);
  }

  // MongoDB duplicate key -> 409
  if (err?.code === 11000) {
    const field = Object.keys(err.keyPattern || err.keyValue || {})[0] || "field";
    return fail(res, 409, `A record with this ${field} already exists`);
  }

  // Malformed ObjectId or bad BSON value -> 400
  if (err?.name === "BSONError" || err?.name === "BSONTypeError" || err?.name === "CastError") {
    return fail(res, 400, "Invalid identifier format");
  }

  console.error(`[ERROR] ${req.method} ${req.path}`, err);
  const message = env.isProduction ? "Internal server error" : err?.message || "Internal server error";
  return fail(res, 500, message);
}
