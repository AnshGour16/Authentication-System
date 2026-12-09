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
        { expiresIn: process.env.JWT_EXPIRES_IN || "15m" }
    );
};

/**
 * Verifies against the current secret, then against JWT_SECRET_PREVIOUS if it
 * is configured. This makes a zero-downtime secret rotation possible: set the
 * new secret as JWT_SECRET, keep the old one as JWT_SECRET_PREVIOUS, deploy,
 * then remove the previous secret after the access-token TTL has elapsed.
 */
const verifyToken = (token) => {
    const secrets = [getJwtSecret()];
    if (process.env.JWT_SECRET_PREVIOUS) {
        secrets.push(process.env.JWT_SECRET_PREVIOUS);
    }

    let lastError = null;
    for (const secret of secrets) {
        try {
            return jwt.verify(token, secret);
        } catch (error) {
            lastError = error;
        }
    }

    throw lastError || new Error("Invalid token");
};

module.exports = { signToken, getJwtSecret, verifyToken };
