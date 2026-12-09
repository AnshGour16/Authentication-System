const crypto = require("crypto");
const RefreshToken = require("../models/RefreshToken");

const COOKIE_NAME = "refreshToken";
// Only send the cookie to auth endpoints, not to the rest of the API.
const COOKIE_PATH = "/api/auth";
const DEFAULT_TTL_DAYS = 7;
const MAX_TTL_DAYS = 30;

const getTtlDays = () => {
    const parsed = Number.parseInt(process.env.REFRESH_TOKEN_DAYS || "", 10);
    if (!Number.isFinite(parsed) || parsed < 1 || parsed > MAX_TTL_DAYS) {
        return DEFAULT_TTL_DAYS;
    }
    return parsed;
};

const getRefreshTokenTtlMs = () => getTtlDays() * 24 * 60 * 60 * 1000;

const isProduction = () => process.env.NODE_ENV === "production";

/**
 * Refresh tokens are opaque random values, never JWTs. Only the hash is stored.
 */
const generateRefreshToken = () => crypto.randomBytes(48).toString("base64url");

const hashRefreshToken = (value) =>
    crypto.createHash("sha256").update(String(value)).digest("hex");

const getRefreshCookieOptions = () => ({
    httpOnly: true,
    secure: isProduction(),
    sameSite: "strict",
    path: COOKIE_PATH,
    maxAge: getRefreshTokenTtlMs()
});

const getClearRefreshCookieOptions = () => ({
    httpOnly: true,
    secure: isProduction(),
    sameSite: "strict",
    path: COOKIE_PATH
});

/**
 * Issues one rotation record. On rotation the caller passes the previous
 * record's sessionId/sessionStartedAt so the device list keeps a stable
 * identity while the raw token keeps changing.
 */
const issueRefreshToken = async (user, req, options = {}) => {
    const rawToken = generateRefreshToken();
    const now = new Date();

    await RefreshToken.create({
        user: user._id,
        tokenHash: hashRefreshToken(rawToken),
        tokenVersion: user.tokenVersion || 0,
        sessionId: options.sessionId || crypto.randomUUID(),
        sessionStartedAt: options.sessionStartedAt || now,
        lastUsedAt: now,
        expiresAt: new Date(now.getTime() + getRefreshTokenTtlMs()),
        createdByIp: req && req.ip ? req.ip : null,
        userAgent: req && req.headers && req.headers["user-agent"]
            ? String(req.headers["user-agent"]).substring(0, 80)
            : null
    });

    return rawToken;
};

const revokeRefreshToken = async (rawToken) => {
    if (!rawToken) return;
    await RefreshToken.updateOne(
        { tokenHash: hashRefreshToken(rawToken), revokedAt: null },
        { $set: { revokedAt: new Date() } }
    );
};

const revokeAllRefreshTokensForUser = async (userId) => {
    if (!userId) return;
    await RefreshToken.updateMany(
        { user: userId, revokedAt: null },
        { $set: { revokedAt: new Date() } }
    );
};

/**
 * Revoke every other active session for a user, keeping the current one.
 */
const revokeOtherRefreshTokensForUser = async (userId, currentRawToken) => {
    if (!userId || !currentRawToken) return { modifiedCount: 0 };
    return RefreshToken.updateMany(
        {
            user: userId,
            revokedAt: null,
            tokenHash: { $ne: hashRefreshToken(currentRawToken) }
        },
        { $set: { revokedAt: new Date() } }
    );
};

/**
 * Revoke one session by its current record id, scoped to the owner so a user
 * can never revoke somebody else's device.
 */
const revokeRefreshTokenById = async (userId, tokenId) => {
    if (!userId || !tokenId) return null;
    return RefreshToken.findOneAndUpdate(
        { _id: tokenId, user: userId, revokedAt: null },
        { $set: { revokedAt: new Date() } },
        { returnDocument: "after" }
    );
};

const listActiveRefreshTokensForUser = async (userId) => {
    if (!userId) return [];
    return RefreshToken.find({
        user: userId,
        revokedAt: null,
        expiresAt: { $gt: new Date() }
    })
        .sort({ lastUsedAt: -1 })
        .lean();
};

module.exports = {
    COOKIE_NAME,
    COOKIE_PATH,
    generateRefreshToken,
    hashRefreshToken,
    getRefreshTokenTtlMs,
    getRefreshCookieOptions,
    getClearRefreshCookieOptions,
    issueRefreshToken,
    revokeRefreshToken,
    revokeAllRefreshTokensForUser,
    revokeOtherRefreshTokensForUser,
    revokeRefreshTokenById,
    listActiveRefreshTokensForUser
};
