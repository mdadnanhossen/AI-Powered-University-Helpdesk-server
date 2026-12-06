import { env } from "./src/config/env.js";
import { connectToMongoDB, disconnectFromMongoDB } from "./src/config/db.js";
import { ensureCollections } from "./src/setup/collections.js";
import { createApp } from "./src/app.js";

async function start() {
  // Validates required env (DB_URI, BETTER_AUTH_SECRET, BETTER_AUTH_URL)
  // before anything else — fails fast with the variable NAME only, no values.
  env.dbUri;
  env.betterAuthSecret;
  env.betterAuthUrl;

  await connectToMongoDB();
  await ensureCollections();

  const app = createApp();
  const server = app.listen(env.port, () => {
    console.log(`Server is running on port ${env.port} (${env.nodeEnv})`);
  });

  const shutdown = async (signal) => {
    console.log(`\n${signal} received, shutting down...`);
    server.close(async () => {
      await disconnectFromMongoDB();
      process.exit(0);
    });
    // Force-exit if connections refuse to close gracefully.
    setTimeout(() => process.exit(1), 10000).unref();
  };
  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
}

start().catch((err) => {
  console.error("Failed to start server:", err.message);
  process.exit(1);
});
