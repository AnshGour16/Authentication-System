const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");
const User = require("../models/User");

/**
 * Verifies the bearer token, then re-loads the user from MongoDB.
 *
 * The JWT is only proof of identity. Role, active status, and tokenVersion
 * are read from the database on every request so that demotions,
 * suspensions, deletions, and password changes take effect immediately
 * instead of waiting for the token to expire.
 */
const authMiddleware = async (req, res, next) => {
    try {
        const authHeader = req.headers.authorization;

        if (!authHeader) {
            return res.status(401).json({
                success: false,
                message: "Authorization token required"
            });
        }

        const parts = authHeader.split(" ");
        if (parts.length !== 2 || parts[0] !== "Bearer" || !parts[1]) {
            return res.status(401).json({
                success: false,
                message: "Invalid authorization format"
            });
        }

        let decoded;
        try {
            decoded = jwt.verify(parts[1], process.env.JWT_SECRET);
        } catch (tokenError) {
            return res.status(401).json({
                success: false,
                message: "Invalid or expired token"
            });
        }

        if (!decoded || !decoded.id || !mongoose.Types.ObjectId.isValid(decoded.id)) {
            return res.status(401).json({
                success: false,
                message: "Invalid or expired token"
            });
        }

        const user = await User.findById(decoded.id)
            .select("name email role isActive isDemo tokenVersion");

        if (!user) {
            return res.status(401).json({
                success: false,
                message: "Session is no longer valid. Please sign in again."
            });
        }

        if (user.isActive === false) {
            return res.status(403).json({
                success: false,
                message: "This account has been deactivated. Please contact support."
            });
        }

        // Tokens issued before a password change, role change, or suspension
        // carry an older tokenVersion and are rejected here.
        if ((decoded.tokenVersion || 0) !== (user.tokenVersion || 0)) {
            return res.status(401).json({
                success: false,
                message: "Session has been revoked. Please sign in again."
            });
        }

        // Never trust role/name/email from the token payload.
        req.user = {
            id: String(user._id),
            email: user.email,
            name: user.name,
            role: user.role || "user",
            isDemo: Boolean(user.isDemo),
            tokenVersion: user.tokenVersion || 0
        };

        return next();
    } catch (error) {
        console.error("Auth Middleware Error:", error);
        return res.status(500).json({
            success: false,
            message: "Authentication service unavailable"
        });
    }
};

module.exports = authMiddleware;
