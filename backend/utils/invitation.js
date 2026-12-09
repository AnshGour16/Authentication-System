const crypto = require("crypto");
const { getAppUrl } = require("./emailVerification");

const INVITATION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

const hashInvitationToken = (value) =>
    crypto.createHash("sha256").update(String(value)).digest("hex");

const generateInvitationToken = () => crypto.randomBytes(32).toString("base64url");

const buildInvitationUrl = (req, rawToken) =>
    `${getAppUrl(req)}/accept-invite?token=${encodeURIComponent(rawToken)}`;

module.exports = {
    INVITATION_TTL_MS,
    hashInvitationToken,
    generateInvitationToken,
    buildInvitationUrl
};
