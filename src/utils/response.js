/** Uniform success envelope: { success: true, data } */
export function ok(res, data, statusCode = 200) {
  return res.status(statusCode).json({ success: true, data });
}

/** Uniform error envelope: { success: false, error: { message, details? } } */
export function fail(res, statusCode, message, details) {
  const error = { message };
  if (details !== undefined) error.details = details;
  return res.status(statusCode).json({ success: false, error });
}
