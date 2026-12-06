/** Standardized API error with an HTTP status code. */
export class ApiError extends Error {
  constructor(statusCode, message, details) {
    super(message);
    this.name = "ApiError";
    this.statusCode = statusCode;
    this.details = details;
  }
}

export const errors = {
  badRequest: (msg = "Bad request", details) => new ApiError(400, msg, details),
  unauthorized: (msg = "Authentication required") => new ApiError(401, msg),
  forbidden: (msg = "You do not have permission to perform this action") =>
    new ApiError(403, msg),
  notFound: (msg = "Resource not found") => new ApiError(404, msg),
  conflict: (msg = "Conflict", details) => new ApiError(409, msg, details),
  unprocessable: (msg = "Validation failed", details) =>
    new ApiError(422, msg, details),
  internal: (msg = "Internal server error") => new ApiError(500, msg),
};
