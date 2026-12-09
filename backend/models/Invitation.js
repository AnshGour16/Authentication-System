const mongoose = require("mongoose");

/**
 * Admin invitation. The raw invite token is emailed to the recipient and only
 * its SHA-256 digest is stored. Accepted and revoked invitations are retained
 * for the audit trail rather than deleted.
 */
const invitationSchema = new mongoose.Schema(
    {
        email: {
            type: String,
            required: true,
            lowercase: true,
            trim: true,
            maxlength: 255,
            match: [/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/, "Please provide a valid email address"]
        },
        role: {
            type: String,
            enum: ["user", "admin"],
            default: "admin"
        },
        tokenHash: {
            type: String,
            required: true,
            unique: true
        },
        invitedBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true
        },
        invitedByEmail: {
            type: String,
            default: null
        },
        expiresAt: {
            type: Date,
            required: true
        },
        status: {
            type: String,
            enum: ["pending", "accepted", "revoked", "expired"],
            default: "pending",
            index: true
        },
        acceptedAt: {
            type: Date,
            default: null
        },
        acceptedBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            default: null
        },
        isDemo: {
            type: Boolean,
            default: false,
            index: true
        }
    },
    {
        timestamps: true
    }
);

// At most one pending invitation per email address.
invitationSchema.index(
    { email: 1 },
    { unique: true, partialFilterExpression: { status: "pending" } }
);
invitationSchema.index({ status: 1, expiresAt: 1 });

module.exports = mongoose.model("Invitation", invitationSchema);
