/**
 * Runs BEFORE any test file imports src/app.js.
 *
 * dotenv does not override variables that are already set, so assigning them
 * here guarantees the tests never touch the real database or real admin list.
 * No imports here on purpose — env.js pulls in dotenv when first imported.
 */
process.env.NODE_ENV = "test";
process.env.DB_NAME = "university-helpdesk-test";
process.env.ADMIN_EMAILS = "admin@nubt.test";
process.env.CLIENT_URL = "http://localhost:3000";
