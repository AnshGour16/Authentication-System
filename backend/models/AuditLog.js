const mongoose = require("mongoose");

/**
 * Append-only security audit trail.
 *
 * Writes use AuditLog.create()/insertMany(). Every update and delete path is
 * rejected by middleware so an application bug (or a compromised admin
 * session) cannot rewrite history. Retention is intentionally not implemented
 * with a TTL index because that would make the log mutable.
 */
const auditLogSchema = new mongoose.Schema(
    {
        event: {
            type: String,
            required: true,
            index: true
        },
        status: {
            type: String,
            enum: ["success", "failure", "denied"],
            default: "success"
        },
        actor: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            default: null
        },
        actorEmail: {
            type: String,
            default: null
        },
        actorName: {
            type: String,
            default: null
        },
        actorRole: {
            type: String,
            default: null
        },
        target: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            default: null
        },
        targetEmail: {
            type: String,
            default: null
        },
        targetName: {
            type: String,
            default: null
        },
        ip: {
            type: String,
            default: null
        },
        userAgent: {
            type: String,
            default: null
        },
        metadata: {
            type: mongoose.Schema.Types.Mixed,
            default: null
        },
        isDemo: {
            type: Boolean,
            default: false,
            index: true
        }
    },
    {
        timestamps: { createdAt: true, updatedAt: false }
    }
);

auditLogSchema.index({ createdAt: -1 });
auditLogSchema.index({ isDemo: 1, createdAt: -1 });

auditLogSchema.pre("save", async function auditSaveGuard() {
    if (!this.isNew) {
        throw new Error("Audit logs are immutable and cannot be modified.");
    }
});

// Mongoose 9 runs query hooks as promise middleware and no longer hands them a
// `next` callback. Throwing rejects the operation.
const blockMutation = async function auditQueryGuard() {
    throw new Error("Audit logs are immutable and cannot be modified or deleted.");
};

[
    "updateOne",
    "updateMany",
    "deleteOne",
    "deleteMany",
    "findOneAndUpdate",
    "findOneAndDelete",
    "findOneAndReplace",
    "replaceOne"
].forEach((operation) => {
    auditLogSchema.pre(operation, blockMutation);
});

module.exports = mongoose.model("AuditLog", auditLogSchema);
