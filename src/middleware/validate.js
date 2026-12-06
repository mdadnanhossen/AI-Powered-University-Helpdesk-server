/**
 * Zod validation middleware.
 * Usage: validate(schema, "body" | "query" | "params")
 * On success the parsed (stripped/coerced) value replaces the source;
 * on failure the ZodError flows to the centralized error handler -> 422.
 *
 * Note: in Express 5 `req.query` is a prototype getter with no setter, so we
 * shadow it with an own property instead of assigning directly.
 */
export function validate(schema, source = "body") {
  return (req, res, next) => {
    const result = schema.safeParse(req[source]);
    if (!result.success) return next(result.error);

    if (source === "query") {
      Object.defineProperty(req, "query", {
        value: result.data,
        writable: true,
        enumerable: true,
        configurable: true,
      });
    } else {
      req[source] = result.data;
    }
    return next();
  };
}
