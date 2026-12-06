import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/**/*.test.js"],
    // tests/setup.js must run before any test file imports src/app.js so the
    // test database name is in place before dotenv/app modules load.
    setupFiles: ["./tests/setup.js"],
    testTimeout: 30000,
    hookTimeout: 60000,
    // The whole suite shares one test database; keep files sequential so they
    // never drop/query each other's data.
    fileParallelism: false,
  },
});
