module.exports = {
    testEnvironment: "node",
    setupFiles: ["<rootDir>/tests/setupEnv.js"],
    testTimeout: 20000,
    // Keep the suites deterministic on CI and avoid parallel writes to a
    // shared integration database.
    maxWorkers: 1
};
