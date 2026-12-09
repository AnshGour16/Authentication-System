const mongoose = require("mongoose");

/**
 * One record per email-verification link. The raw token is sent by email and
 * never stored; only its SHA-256 digest is persisted. Links expire after 24
 * hours and the TTL index cleans up old rows.
 */
const emailVerificationTokenSchema = new mongoose.Schema(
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
        expiresAt: {
            type: Date,
            required: true
        },
        consumedAt: {
            type: Date,
            default: null
        }
    },
    {
        timestamps: true
    }
);

emailVerificationTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model("EmailVerificationToken", emailVerificationTokenSchema);
