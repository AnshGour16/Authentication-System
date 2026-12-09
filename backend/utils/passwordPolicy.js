const PASSWORD_MIN_LENGTH = 8;
const PASSWORD_MAX_LENGTH = 128;

/**
 * Server-side password policy. The browser meter is only a hint; this is the
 * rule that actually protects the account.
 */
const validatePassword = (password) => {
    if (typeof password !== "string") {
        return "Password must be a string";
    }
    if (password.length < PASSWORD_MIN_LENGTH) {
        return `Password must be at least ${PASSWORD_MIN_LENGTH} characters long`;
    }
    if (password.length > PASSWORD_MAX_LENGTH) {
        return `Password cannot exceed ${PASSWORD_MAX_LENGTH} characters`;
    }
    if (!/[a-z]/.test(password)) {
        return "Password must contain at least one lowercase letter";
    }
    if (!/[A-Z]/.test(password)) {
        return "Password must contain at least one uppercase letter";
    }
    if (!/[0-9]/.test(password)) {
        return "Password must contain at least one number";
    }
    if (!/[^A-Za-z0-9]/.test(password)) {
        return "Password must contain at least one symbol";
    }
    return null;
};

module.exports = {
    validatePassword,
    PASSWORD_MIN_LENGTH,
    PASSWORD_MAX_LENGTH
};
