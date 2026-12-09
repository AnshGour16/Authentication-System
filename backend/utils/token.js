const jwt = require("jsonwebtoken");

const getJwtSecret = () => {
    const secret = process.env.JWT_SECRET;
    if (!secret) {
        throw new Error("JWT_SECRET is not configured");
    }
    return secret;
};

/**
 * Signs a short-lived access token containing the fields the API needs.
 * `tokenVersion` lets the server invalidate every existing token for a user
 * after a password change, role change, or suspension.
 */
const signToken = (user) => {
    return jwt.sign(
        {
            id: user._id,
            email: user.email,
            name: user.name,
            role: user.role || "user",
            tokenVersion: user.tokenVersion || 0,
            isDemo: Boolean(user.isDemo)
        },
        getJwtSecret(),
        { expiresIn: process.env.JWT_EXPIRES_IN || "24h" }
    );
};

module.exports = { signToken, getJwtSecret };
