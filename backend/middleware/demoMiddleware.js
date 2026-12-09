/**
 * Demo guard.
 *
 * Demo accounts are intentionally public (credentials are shown on the login
 * page), so they must never be able to mutate shared data. Auth middleware
 * runs first and populates req.user, including the isDemo flag from the DB.
 *
 * Set DEMO_READ_ONLY=false to disable this guard in a private environment.
 */
const demoReadOnly = (req, res, next) => {
    if (process.env.DEMO_READ_ONLY === "false") {
        return next();
    }

    if (req.user && req.user.isDemo) {
        return res.status(403).json({
            success: false,
            message: "This is a read-only demo account. Sign up for your own account to make changes.",
            demoReadOnly: true
        });
    }

    return next();
};

module.exports = demoReadOnly;
