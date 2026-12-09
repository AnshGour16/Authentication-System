const express = require("express");
const {
    register,
    login,
    refreshSession,
    logout,
    forgotPassword,
    verifyOtp,
    resetPassword,
    verifyEmail,
    resendVerification,
    getInvitation,
    acceptInvitation,
    getProfile,
    updateProfile,
    changePassword,
    getSessions,
    revokeSession,
    revokeOtherSessions
} = require("../controllers/authController");
const authMiddleware = require("../middleware/authMiddleware");
const demoReadOnly = require("../middleware/demoMiddleware");
const { authLimiter, otpLimiter } = require("../middleware/rateLimiter");

const router = express.Router();

// Public Routes with Rate Limiting Protection
router.post("/register", authLimiter, register);
router.post("/login", authLimiter, login);

// Refresh rotation reads an httpOnly cookie, not a Bearer token, so it must
// stay outside the authMiddleware chain.
router.post("/refresh", authLimiter, refreshSession);
router.post("/logout", logout);

router.post("/forgot-password", otpLimiter, forgotPassword);
router.post("/verify-otp", otpLimiter, verifyOtp);
router.post("/reset-password", otpLimiter, resetPassword);

// Email verification. Unknown addresses receive a generic response.
router.post("/verify-email", otpLimiter, verifyEmail);
router.post("/resend-verification", otpLimiter, resendVerification);

// Admin invitations. The token is emailed; unauthenticated recipients must be
// able to inspect it and set their password.
router.get("/invitation", otpLimiter, getInvitation);
router.post("/accept-invite", authLimiter, acceptInvitation);

// Protected Routes (Require Valid Bearer Token)
router.get("/profile", authMiddleware, getProfile);
router.put("/profile", authMiddleware, demoReadOnly, updateProfile);
router.post("/change-password", authMiddleware, demoReadOnly, changePassword);

// User-facing device/session management.
router.get("/sessions", authMiddleware, getSessions);
router.delete("/sessions/:id", authMiddleware, demoReadOnly, revokeSession);
router.post("/sessions/revoke-others", authMiddleware, demoReadOnly, revokeOtherSessions);

module.exports = router;
