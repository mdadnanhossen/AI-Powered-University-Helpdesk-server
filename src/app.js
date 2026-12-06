import express from "express";
import cors from "cors";
import { env } from "./config/env.js";
import { auth } from "./config/auth.js";
import { toNodeHandler } from "better-auth/node";
import apiRoutes from "./routes/index.js";
import { errorHandler, notFound } from "./middleware/error.js";

/**
 * Builds the Express app (used by both index.js and the test suite).
 *
 * Security posture:
 * - CORS restricted to CLIENT_URL (env), credentials allowed, no wildcard.
 * - JSON body capped at 100kb; query/params validated by Zod.
 * - Better Auth mounted at /api/auth (sign-up/sign-in/sign-out/get-session).
 */
export function createApp() {
  const app = express();

  app.disable("x-powered-by");

  const allowedOrigins = env.clientUrl
    ? env.clientUrl.split(",").map((u) => u.trim()).filter(Boolean)
    : [];

  app.use(
    cors({
      origin(origin, callback) {
        // Allow same-origin/non-browser requests (no Origin header) and only
        // explicitly configured origins otherwise — never a wildcard.
        if (!origin || allowedOrigins.includes(origin)) {
          return callback(null, true);
        }
        return callback(null, false);
      },
      credentials: true,
      methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
      allowedHeaders: ["Content-Type", "Authorization"],
      maxAge: 86400,
    })
  );

  // Better Auth routes mounted BEFORE express.json so toNodeHandler reads the
  // raw request stream itself (its own body-size limit applies there).
  app.use("/api/auth", toNodeHandler(auth.handler));

  app.use(express.json({ limit: "100kb" }));

  app.get("/", (req, res) => {
    res.send("Server is running successfully!");
  });

  app.use("/api", apiRoutes);

  app.use(notFound);
  app.use(errorHandler);

  return app;
}
