const mongoose = require("mongoose");
const AuditLog = require("../models/AuditLog");

const toObjectIdOrNull = (value) => {
    if (!value) return null;
    const candidate = value._id || value.id || value;
    return mongoose.Types.ObjectId.isValid(candidate) ? candidate : null;
};

const normalizePrincipal = (principal) => {
    if (!principal) {
        return { id: null, email: null, role: null, isDemo: false };
    }

    return {
        id: toObjectIdOrNull(principal),
        email: principal.email ? String(principal.email).toLowerCase().slice(0, 255) : null,
        name: principal.name ? String(principal.name).slice(0, 120) : null,
        role: principal.role || null,
        isDemo: Boolean(principal.isDemo)
    };
};

/**
 * Appends one event to the immutable audit trail.
 *
 * Audit failures are logged but never fail the user-facing request: an outage
 * in logging must not break sign-in or a password reset. No secrets, tokens,
 * or password material may be put in metadata.
 */
const recordAuditEvent = async ({
    req = null,
    event,
    status = "success",
    actor = null,
    target = null,
    metadata = null,
    isDemo
}) => {
    try {
        // Never let a disconnected database buffer audit writes for ten
        // seconds inside a request. The API's own readiness gate reports the
        // outage; the audit trail resumes as soon as the connection is up.
        if (mongoose.connection.readyState !== 1) {
            console.warn("Audit log skipped: database not connected.");
            return;
        }

        const actorInfo = normalizePrincipal(actor);
        const targetInfo = normalizePrincipal(target);
        const demo =
            typeof isDemo === "boolean"
                ? isDemo
                : actorInfo.isDemo || targetInfo.isDemo;

        await AuditLog.create({
            event,
            status,
            actor: actorInfo.id,
            actorEmail: actorInfo.email,
            actorName: actorInfo.name,
            actorRole: actorInfo.role,
            target: targetInfo.id,
            targetEmail: targetInfo.email,
            targetName: targetInfo.name,
            ip: req && req.ip ? req.ip : null,
            userAgent:
                req && req.headers && req.headers["user-agent"]
                    ? String(req.headers["user-agent"]).substring(0, 120)
                    : null,
            metadata: metadata || null,
            isDemo: demo
        });
    } catch (error) {
        console.error("Audit log write failed:", error.message || error);
    }
};

module.exports = { recordAuditEvent };
