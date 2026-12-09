/**
 * Runs before the test framework and before any test module is loaded.
 *
 * The developer machine may export NODE_ENV=development globally. Jest only
 * defaults NODE_ENV to "test" when it is unset, so force it here. This is what
 * keeps server.js from connecting to the real MONGO_URI during tests.
 */
process.env.NODE_ENV = "test";
process.env.DEMO_READ_ONLY = "true";

if (!process.env.JWT_SECRET) {
    process.env.JWT_SECRET = "test_only_secret_do_not_use_in_production";
}
