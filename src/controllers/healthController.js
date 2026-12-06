import { ok } from "../utils/response.js";
import { pingDb } from "../config/db.js";
import { env } from "../config/env.js";

/**
 * GET /api/health — public liveness/readiness probe.
 * Reports DB connectivity without leaking connection strings or secrets.
 */
export async function getHealth(req, res) {
  const dbUp = await pingDb();
  return ok(res, {
    status: dbUp ? "ok" : "degraded",
    database: dbUp ? "connected" : "disconnected",
    environment: env.nodeEnv,
    timestamp: new Date().toISOString(),
    uptimeSeconds: Math.round(process.uptime()),
  });
}
