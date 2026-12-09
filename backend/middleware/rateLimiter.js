const { rateLimit } = require("express-rate-limit");
const MongoRateLimitStore = require("../utils/mongoRateLimitStore");

// Tests deliberately exercise handlers without a database; the production
// limiter store is covered by integration tests and its own unit tests.
const skipLimiter = () =>
    process.env.NODE_ENV === "test" || Boolean(process.env.JEST_WORKER_ID);

const buildLimiter = ({ prefix, windowMs, limit, message }) =>
    rateLimit({
        windowMs,
        limit,
        standardHeaders: true,
        legacyHeaders: false,
        skip: skipLimiter,
        store: new MongoRateLimitStore({ prefix, windowMs }),
        message: {
            success: false,
            message
        }
    });

// General API rate limiter (100 requests per 15 minutes).
const apiLimiter = buildLimiter({
    prefix: "api:",
    windowMs: 15 * 60 * 1000,
    limit: 100,
    message: "Too many requests from this IP. Please try again after 15 minutes."
});

// Sensitive authentication endpoints (30 requests per 15 minutes).
const authLimiter = buildLimiter({
    prefix: "auth:",
    windowMs: 15 * 60 * 1000,
    limit: 30,
    message: "Too many authentication attempts. Please try again after 15 minutes."
});

// OTP, verification, and password-recovery endpoints (10 per 15 minutes).
const otpLimiter = buildLimiter({
    prefix: "otp:",
    windowMs: 15 * 60 * 1000,
    limit: 10,
    message: "Too many verification requests. Please wait 15 minutes before requesting again."
});

// Admin invitation creation (20 per 15 minutes).
const invitationLimiter = buildLimiter({
    prefix: "invite:",
    windowMs: 15 * 60 * 1000,
    limit: 20,
    message: "Too many invitation requests. Please try again after 15 minutes."
});

module.exports = { apiLimiter, authLimiter, otpLimiter, invitationLimiter };
