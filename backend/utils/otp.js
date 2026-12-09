const crypto = require("crypto");
const OtpToken = require("../models/OtpToken");

const OTP_TTL_MS = 10 * 60 * 1000;
const OTP_MAX_ATTEMPTS = 5;
const OTP_PURPOSE = "password_reset";

const getOtpPepper = () => {
    const secret = process.env.OTP_HASH_SECRET || process.env.JWT_SECRET;
    if (!secret) {
        throw new Error("OTP hash secret is not configured");
    }
    return secret;
};

/**
 * Six-digit codes have only one million possible values, so a plain hash is
 * not enough if the database leaks. The HMAC pepper lives only in the server
 * environment, making offline recovery impractical without it.
 */
const hashOtp = (userId, code) =>
    crypto
        .createHmac("sha256", getOtpPepper())
        .update(`${String(userId)}:${String(code)}`)
        .digest("hex");

const constantTimeEqual = (left, right) => {
    const leftBuffer = Buffer.from(String(left), "utf8");
    const rightBuffer = Buffer.from(String(right), "utf8");
    if (leftBuffer.length !== rightBuffer.length) return false;
    return crypto.timingSafeEqual(leftBuffer, rightBuffer);
};

const generateOtp = () => crypto.randomInt(100000, 1000000).toString();

const issueOtp = async (user, req, purpose = OTP_PURPOSE) => {
    const now = new Date();

    // Only one live code per purpose. Requesting a new one invalidates any
    // older code instead of leaving multiple valid reset secrets behind.
    await OtpToken.updateMany(
        { user: user._id, purpose, consumedAt: null },
        { $set: { consumedAt: now } }
    );

    const code = generateOtp();
    await OtpToken.create({
        user: user._id,
        purpose,
        tokenHash: hashOtp(user._id, code),
        expiresAt: new Date(now.getTime() + OTP_TTL_MS),
        attempts: 0,
        maxAttempts: OTP_MAX_ATTEMPTS,
        requestedByIp: req && req.ip ? req.ip : null,
        userAgent: req && req.headers && req.headers["user-agent"]
            ? String(req.headers["user-agent"]).substring(0, 80)
            : null
    });

    return code;
};

const findLatestActiveOtp = async (userId, purpose = OTP_PURPOSE) => {
    return OtpToken.findOne({ user: userId, purpose, consumedAt: null }).sort({ createdAt: -1 });
};

/**
 * Validates a code against the live record.
 *
 * Returns { ok: true } on success, or { ok: false, reason } where reason is
 * "expired", "invalid", or "too_many". Successful verification can optionally
 * consume the record for a single-use flow such as password reset.
 */
const verifyOtpCode = async (user, code, { consume = false, purpose = OTP_PURPOSE } = {}) => {
    const record = await findLatestActiveOtp(user._id, purpose);

    if (!record) {
        return { ok: false, reason: "expired" };
    }

    if (!record.expiresAt || new Date(record.expiresAt) <= new Date()) {
        record.consumedAt = new Date();
        await record.save();
        return { ok: false, reason: "expired" };
    }

    if (!constantTimeEqual(hashOtp(user._id, code), record.tokenHash)) {
        record.attempts = (record.attempts || 0) + 1;
        const maxAttempts = record.maxAttempts || OTP_MAX_ATTEMPTS;

        if (record.attempts >= maxAttempts) {
            record.consumedAt = new Date();
            await record.save();
            return { ok: false, reason: "too_many" };
        }

        await record.save();
        return {
            ok: false,
            reason: "invalid",
            attemptsRemaining: Math.max(0, maxAttempts - record.attempts)
        };
    }

    record.verifiedAt = record.verifiedAt || new Date();
    if (consume) {
        record.consumedAt = new Date();
    }
    await record.save();

    return { ok: true, record };
};

module.exports = {
    OTP_TTL_MS,
    OTP_MAX_ATTEMPTS,
    OTP_PURPOSE,
    generateOtp,
    hashOtp,
    issueOtp,
    verifyOtpCode
};
