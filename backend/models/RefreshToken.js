const mongoose = require("mongoose");

/**
 * One record per issued refresh token. Only a SHA-256 hash of the token is
 * stored, so a database leak cannot be replayed. Rotation marks the old record
 * revoked and links it to its replacement for reuse detection.
 *
 * The TTL index removes expired records automatically; the auth code still
 * checks expiresAt explicitly so a lagging TTL monitor can never extend a
 * session.
 */
const refreshTokenSchema = new mongoose.Schema(
    {
        user: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
            index: true
        },
        tokenHash: {
            type: String,
            required: true,
            unique: true
        },
        tokenVersion: {
            type: Number,
            default: 0
        },
        expiresAt: {
            type: Date,
            required: true
        },
        createdByIp: {
            type: String,
            default: null
        },
        userAgent: {
            type: String,
            default: null
        },
        revokedAt: {
            type: Date,
            default: null
        },
        replacedByTokenHash: {
            type: String,
            default: null
        }
    },
    {
        timestamps: true
    }
);

refreshTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model("RefreshToken", refreshTokenSchema);
