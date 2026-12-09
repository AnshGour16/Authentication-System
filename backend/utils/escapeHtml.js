/**
 * Escapes text before it is embedded in an HTML template (for example, the
 * name shown inside the OTP email). Never rely on client-side escaping alone.
 */
const escapeHtml = (value) => {
    return String(value ?? "").replace(/[&<>"']/g, (character) => {
        switch (character) {
            case "&":
                return "&amp;";
            case "<":
                return "&lt;";
            case ">":
                return "&gt;";
            case '"':
                return "&quot;";
            case "'":
                return "&#39;";
            default:
                return character;
        }
    });
};

module.exports = escapeHtml;
