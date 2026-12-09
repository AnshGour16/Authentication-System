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

const issueRefreshToken = async (user, req) => {
    const rawToken = generateRefreshToken();
    await RefreshToken.create({
        user: user._id,
        tokenHash: hashRefreshToken(rawToken),
        tokenVersion: user.tokenVersion || 0,
        expiresAt: new Date(Date.now() + getRefreshTokenTtlMs()),
        createdByIp: req.ip || null,
        userAgent: req.headers["user-agent"]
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
    revokeAllRefreshTokensForUser
};
