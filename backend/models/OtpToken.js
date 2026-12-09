const mongoose = require("mongoose");

/**
 * Password-reset OTPs live in their own collection and are never stored in
 * plaintext. Only an HMAC-SHA256 digest (peppered with a server-side secret)
 * is persisted, so a database leak cannot be used to recover a live code.
 *
 * The TTL index removes expired rows automatically. Auth code still checks
 * expiresAt explicitly so a lagging TTL monitor can never extend a code.
 */
const otpTokenSchema = new mongoose.Schema(
    {
        user: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
            index: true
        },
        purpose: {
            type: String,
            enum: ["password_reset"],
            default: "password_reset"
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
        attempts: {
            type: Number,
            default: 0
        },
        maxAttempts: {
            type: Number,
            default: 5
        },
        verifiedAt: {
            type: Date,
            default: null
        },
        consumedAt: {
            type: Date,
            default: null
        },
        requestedByIp: {
            type: String,
            default: null
        },
        userAgent: {
            type: String,
            default: null
        }
    },
    {
        timestamps: true
    }
);

otpTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
otpTokenSchema.index({ user: 1, purpose: 1, createdAt: -1 });

module.exports = mongoose.model("OtpToken", otpTokenSchema);
