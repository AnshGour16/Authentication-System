const crypto = require("crypto");
const EmailVerificationToken = require("../models/EmailVerificationToken");

const EMAIL_VERIFICATION_TTL_MS = 24 * 60 * 60 * 1000;

/**
 * Email verification is enforced in production by default. Set
 * EMAIL_VERIFICATION_REQUIRED=false to disable it (for example in a private
 * deployment that does not have SMTP configured), or =true to force it in
 * development.
 */
const isEmailVerificationRequired = () => {
    const explicit = process.env.EMAIL_VERIFICATION_REQUIRED;
    if (explicit === "true") return true;
    if (explicit === "false") return false;
    return process.env.NODE_ENV === "production";
};

const hashEmailVerificationToken = (value) =>
    crypto.createHash("sha256").update(String(value)).digest("hex");

const generateEmailVerificationToken = () => crypto.randomBytes(32).toString("base64url");

const getAppUrl = (req) => {
    const configured = process.env.APP_URL;
    if (configured) {
        return configured.replace(/\/+$/, "");
    }

    const host = req && typeof req.get === "function" ? req.get("host") : null;
    if (!host) return "http://localhost:5000";

    return `${req.protocol || "http"}://${host}`;
};

const buildEmailVerificationUrl = (req, rawToken) =>
    `${getAppUrl(req)}/verify-email?token=${encodeURIComponent(rawToken)}`;

const issueEmailVerificationToken = async (user) => {
    const now = new Date();

    // Only the newest link is valid.
    await EmailVerificationToken.updateMany(
        { user: user._id, consumedAt: null },
        { $set: { consumedAt: now } }
    );

    const rawToken = generateEmailVerificationToken();
    await EmailVerificationToken.create({
        user: user._id,
        tokenHash: hashEmailVerificationToken(rawToken),
        expiresAt: new Date(now.getTime() + EMAIL_VERIFICATION_TTL_MS)
    });

    return rawToken;
};

/**
 * Consumes a link. Returns the owning user id when the token is valid, or null
 * when it is unknown, already used, or expired.
 */
const consumeEmailVerificationToken = async (rawToken) => {
    if (!rawToken || typeof rawToken !== "string") return null;

    const record = await EmailVerificationToken.findOne({
        tokenHash: hashEmailVerificationToken(rawToken),
        consumedAt: null
    });

    if (!record) return null;

    if (!record.expiresAt || new Date(record.expiresAt) <= new Date()) {
        record.consumedAt = new Date();
        await record.save();
        return null;
    }

    record.consumedAt = new Date();
    await record.save();

    return record.user;
};

module.exports = {
    EMAIL_VERIFICATION_TTL_MS,
    isEmailVerificationRequired,
    hashEmailVerificationToken,
    generateEmailVerificationToken,
    getAppUrl,
    buildEmailVerificationUrl,
    issueEmailVerificationToken,
    consumeEmailVerificationToken
};
