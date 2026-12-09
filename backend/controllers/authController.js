const crypto = require("crypto");
const mongoose = require("mongoose");
const User = require("../models/User");
const RefreshToken = require("../models/RefreshToken");
const bcrypt = require("bcrypt");
const sendEmail = require("../utils/sendEmail");
const { signToken } = require("../utils/token");
const { validatePassword } = require("../utils/passwordPolicy");
const escapeHtml = require("../utils/escapeHtml");
const {
    COOKIE_NAME,
    generateRefreshToken,
    hashRefreshToken,
    getRefreshTokenTtlMs,
    getRefreshCookieOptions,
    getClearRefreshCookieOptions,
    issueRefreshToken,
    revokeRefreshToken,
    revokeAllRefreshTokensForUser
} = require("../utils/refreshToken");

const BCRYPT_ROUNDS = 12;
const ROTATION_GRACE_MS = 10 * 1000;

const serializeUser = (user) => ({
    id: user._id,
    name: user.name,
    email: user.email,
    role: user.role || "user",
    isActive: user.isActive !== false,
    isDemo: Boolean(user.isDemo),
    lastLogin: user.lastLogin
});

// 1. REGISTER USER
const register = async (req, res) => {
    try {
        const { name, email, password } = req.body;

        // Check required fields
        if (!name || !email || !password) {
            return res.status(400).json({
                success: false,
                message: "All fields are required"
            });
        }

        // Type checking to prevent NoSQL operator injection
        if (typeof name !== "string" || typeof email !== "string" || typeof password !== "string") {
            return res.status(400).json({
                success: false,
                message: "Invalid input types"
            });
        }

        const trimmedName = name.trim();
        if (trimmedName.length === 0) {
            return res.status(400).json({
                success: false,
                message: "Name cannot be empty"
            });
        }

        if (trimmedName.length > 100) {
            return res.status(400).json({
                success: false,
                message: "Name cannot exceed 100 characters"
            });
        }

        // Names are rendered in admin tables and emails. Reject HTML delimiters
        // at the boundary; output escaping is still applied as defence in depth.
        if (/[<>]/.test(trimmedName)) {
            return res.status(400).json({
                success: false,
                message: "Name contains invalid characters"
            });
        }

        if (email.length > 255) {
            return res.status(400).json({
                success: false,
                message: "Email cannot exceed 255 characters"
            });
        }

        // Email regex validation
        const emailRegex = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;
        if (!emailRegex.test(email)) {
            return res.status(400).json({
                success: false,
                message: "Please provide a valid email address"
            });
        }

        const passwordError = validatePassword(password);
        if (passwordError) {
            return res.status(400).json({
                success: false,
                message: passwordError
            });
        }

        // Check if email already exists
        const normalizedEmail = email.toLowerCase().trim();
        const existingUser = await User.findOne({ email: normalizedEmail });

        if (existingUser) {
            return res.status(409).json({
                success: false,
                message: "Email already registered"
            });
        }

        // Hash password
        const hashedPassword = await bcrypt.hash(password, BCRYPT_ROUNDS);

        // Public registration can NEVER choose a role. Admins are provisioned
        // separately (seed script / invite flow / trusted back office).
        const role = "user";

        // Save new user in MongoDB
        const newUser = await User.create({
            name: trimmedName,
            email: normalizedEmail,
            password: hashedPassword,
            role
        });

        res.status(201).json({
            success: true,
            message: "User registered successfully",
            userId: newUser._id,
            role: newUser.role
        });

    } catch (error) {
        console.error("Register Error:", error);
        res.status(500).json({
            success: false,
            message: "Internal Server Error"
        });
    }
};

// 2. LOGIN USER
const login = async (req, res) => {
    try {
        const { email, password } = req.body;

        // Check fields
        if (!email || !password) {
            return res.status(400).json({
                success: false,
                message: "Email and password are required"
            });
        }

        // Type checking to prevent NoSQL operator injection
        if (typeof email !== "string" || typeof password !== "string") {
            return res.status(400).json({
                success: false,
                message: "Invalid input types"
            });
        }

        if (password.length > 128) {
            return res.status(401).json({
                success: false,
                message: "Invalid email or password"
            });
        }

        const normalizedEmail = email.toLowerCase().trim();

        // Find user in MongoDB. password is select:false by default, so opt in
        // explicitly for this comparison only.
        const user = await User.findOne({ email: normalizedEmail }).select("+password");

        if (!user) {
            return res.status(401).json({
                success: false,
                message: "Invalid email or password"
            });
        }

        // Defence in depth: a user without a stored hash can never authenticate.
        if (!user.password) {
            return res.status(401).json({
                success: false,
                message: "Invalid email or password"
            });
        }

        // Account Lockout Defense: Check if account is temporarily locked
        if (user.lockUntil && user.lockUntil > new Date()) {
            const remainingMinutes = Math.ceil((user.lockUntil.getTime() - Date.now()) / (60 * 1000));
            return res.status(423).json({
                success: false,
                message: `Account is temporarily locked due to multiple failed login attempts. Try again in ${remainingMinutes} minute(s).`,
                isLocked: true,
                remainingMinutes
            });
        }

        // Account Status Check: Ensure account is active
        if (user.isActive === false) {
            return res.status(403).json({
                success: false,
                message: "This account has been deactivated by an administrator. Please contact support."
            });
        }

        // Compare password
        const isPasswordCorrect = await bcrypt.compare(
            password,
            user.password
        );

        // trust proxy is configured in server.js, so req.ip is the client IP
        // (not a spoofable raw X-Forwarded-For header).
        const clientIp = req.ip || "unknown";
        const clientDevice = req.headers["user-agent"] ? req.headers["user-agent"].substring(0, 80) : "Browser";

        if (!isPasswordCorrect) {
            user.loginAttempts = (user.loginAttempts || 0) + 1;
            let message = "Invalid email or password";

            if (user.loginAttempts >= 5) {
                user.lockUntil = new Date(Date.now() + 15 * 60 * 1000); // 15-minute lock
                user.loginAttempts = 0;
                message = "Account locked for 15 minutes due to 5 consecutive failed login attempts.";
            }

            if (!user.loginHistory) user.loginHistory = [];
            user.loginHistory.unshift({
                timestamp: new Date(),
                ip: clientIp,
                device: clientDevice,
                status: "failed"
            });
            if (user.loginHistory.length > 10) user.loginHistory = user.loginHistory.slice(0, 10);

            await user.save();

            return res.status(401).json({
                success: false,
                message,
                attemptsRemaining: user.lockUntil ? 0 : Math.max(0, 5 - user.loginAttempts)
            });
        }

        // Successful Login: Reset lockout counters & log activity
        user.loginAttempts = 0;
        user.lockUntil = null;
        user.lastLogin = new Date();
        user.lastLoginIp = clientIp;
        user.lastLoginDevice = clientDevice;

        if (!user.loginHistory) user.loginHistory = [];
        user.loginHistory.unshift({
            timestamp: new Date(),
            ip: clientIp,
            device: clientDevice,
            status: "success"
        });
        if (user.loginHistory.length > 10) user.loginHistory = user.loginHistory.slice(0, 10);

        await user.save();

        // Generate a short-lived access token plus a rotating refresh session.
        const token = signToken(user);
        const refreshToken = await issueRefreshToken(user, req);

        res.cookie(COOKIE_NAME, refreshToken, getRefreshCookieOptions());

        res.status(200).json({
            success: true,
            message: "Login successful",
            token,
            user: serializeUser(user)
        });

    } catch (error) {
        console.error("Login Error:", error);
        res.status(500).json({
            success: false,
            message: "Internal Server Error"
        });
    }
};

// 3. ROTATE THE REFRESH SESSION
const refreshSession = async (req, res) => {
    const presentedToken = req.cookies ? req.cookies[COOKIE_NAME] : null;
    const clearCookie = () => res.clearCookie(COOKIE_NAME, getClearRefreshCookieOptions());

    if (!presentedToken) {
        return res.status(401).json({
            success: false,
            message: "Refresh session missing. Please sign in again."
        });
    }

    try {
        const record = await RefreshToken.findOne({
            tokenHash: hashRefreshToken(presentedToken)
        });

        if (!record) {
            clearCookie();
            return res.status(401).json({
                success: false,
                message: "Refresh session is invalid. Please sign in again."
            });
        }

        // Replaying an already-rotated token is a theft signal. Allow a short
        // grace window so two tabs refreshing at once do not nuke the session,
        // then revoke every token for that user. During the grace window the
        // winning request's Set-Cookie is authoritative for the shared jar, so
        // this response must not clear it.
        if (record.revokedAt) {
            const age = Date.now() - new Date(record.revokedAt).getTime();
            if (!record.replacedByTokenHash || age > ROTATION_GRACE_MS) {
                await revokeAllRefreshTokensForUser(record.user);
                clearCookie();
            }
            return res.status(401).json({
                success: false,
                message: "Refresh session has already been used. Please sign in again."
            });
        }

        if (new Date(record.expiresAt) <= new Date()) {
            record.revokedAt = new Date();
            await record.save();
            clearCookie();
            return res.status(401).json({
                success: false,
                message: "Refresh session expired. Please sign in again."
            });
        }

        const user = await User.findById(record.user);
        if (!user || user.isActive === false) {
            await revokeAllRefreshTokensForUser(record.user);
            clearCookie();
            return res.status(401).json({
                success: false,
                message: "Session is no longer valid. Please sign in again."
            });
        }

        if ((record.tokenVersion || 0) !== (user.tokenVersion || 0)) {
            record.revokedAt = new Date();
            await record.save();
            clearCookie();
            return res.status(401).json({
                success: false,
                message: "Session has been revoked. Please sign in again."
            });
        }

        const newToken = generateRefreshToken();
        const newTokenHash = hashRefreshToken(newToken);

        // Atomically claim the old record. If another request won the race,
        // this one must not mint a second valid session.
        const claimed = await RefreshToken.findOneAndUpdate(
            { _id: record._id, revokedAt: null },
            { $set: { revokedAt: new Date(), replacedByTokenHash: newTokenHash } },
            { new: true }
        );

        if (!claimed) {
            // Another request rotated this token between our read and write.
            // Its response sets the new cookie in the shared browser jar; do
            // not clear it here or the winning session is lost.
            return res.status(401).json({
                success: false,
                message: "Refresh session has already been used. Please sign in again."
            });
        }

        await RefreshToken.create({
            user: user._id,
            tokenHash: newTokenHash,
            tokenVersion: user.tokenVersion || 0,
            expiresAt: new Date(Date.now() + getRefreshTokenTtlMs()),
            createdByIp: req.ip || null,
            userAgent: req.headers["user-agent"]
                ? String(req.headers["user-agent"]).substring(0, 80)
                : null
        });

        res.cookie(COOKIE_NAME, newToken, getRefreshCookieOptions());
        res.status(200).json({
            success: true,
            token: signToken(user),
            user: serializeUser(user)
        });
    } catch (error) {
        console.error("Refresh Session Error:", error);
        res.status(500).json({
            success: false,
            message: "Internal Server Error"
        });
    }
};

// 4. LOGOUT - REVOKE THE REFRESH SESSION
const logout = async (req, res) => {
    try {
        const presentedToken = req.cookies ? req.cookies[COOKIE_NAME] : null;
        await revokeRefreshToken(presentedToken);
        res.clearCookie(COOKIE_NAME, getClearRefreshCookieOptions());
        res.status(200).json({
            success: true,
            message: "Signed out successfully"
        });
    } catch (error) {
        console.error("Logout Error:", error);
        res.status(500).json({
            success: false,
            message: "Internal Server Error"
        });
    }
};

// 5. FORGOT PASSWORD - GENERATE & SEND OTP
const forgotPassword = async (req, res) => {
    try {
        const { email } = req.body;

        if (!email) {
            return res.status(400).json({
                success: false,
                message: "Email is required"
            });
        }

        if (typeof email !== "string") {
            return res.status(400).json({
                success: false,
                message: "Valid email is required"
            });
        }

        const normalizedEmail = email.toLowerCase().trim();
        const user = await User.findOne({ email: normalizedEmail });

        // Always return the same response whether or not the account exists.
        // This prevents account enumeration. In development, the OTP is echoed
        // back so the flow can be tested without SMTP. In production it never is.
        const genericResponse = {
            success: true,
            message: "If an account exists for that email, a verification code has been sent."
        };

        if (!user) {
            return res.status(200).json(genericResponse);
        }

        // Demo accounts are read-only. Do not let a visitor reset their
        // password and break the shared demo for everyone else.
        const demoReadOnly = process.env.DEMO_READ_ONLY !== "false";
        if (user.isDemo && demoReadOnly) {
            return res.status(200).json(genericResponse);
        }

        // Generate 6-digit secure OTP (crypto.randomInt is CSPRNG-backed).
        const otp = crypto.randomInt(100000, 1000000).toString();

        // Set expiry time (10 minutes from now)
        const otpExpiresAt = new Date(Date.now() + 10 * 60 * 1000);

        // Save OTP & expiry in MongoDB and reset attempts
        user.otp = otp;
        user.otpExpiresAt = otpExpiresAt;
        user.otpAttempts = 0;
        await user.save();

        // Send Email with OTP. user.name is attacker-controlled text, so escape
        // it before embedding in HTML.
        const emailHtml = `
            <div style="font-family: Arial, sans-serif; max-width: 500px; margin: auto; padding: 20px; border: 1px solid #e2e8f0; border-radius: 12px; background: #ffffff;">
                <h2 style="color: #4f46e5; text-align: center; margin-bottom: 20px;">Password Reset Request</h2>
                <p>Hello <strong>${escapeHtml(user.name)}</strong>,</p>
                <p>You requested a one-time password (OTP) to reset your password. Use the code below to proceed:</p>
                <div style="text-align: center; margin: 30px 0;">
                    <span style="display: inline-block; font-size: 32px; font-weight: bold; letter-spacing: 8px; color: #1e1b4b; background: #e0e7ff; padding: 12px 24px; border-radius: 8px;">
                        ${otp}
                    </span>
                </div>
                <p style="color: #64748b; font-size: 14px;">This OTP is valid for <strong>10 minutes</strong>. If you did not request this, please ignore this email.</p>
                <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 20px 0;" />
                <p style="text-align: center; font-size: 12px; color: #94a3b8;">Authentication System</p>
            </div>
        `;

        // Await email delivery so serverless lambda (Vercel) does not terminate prematurely
        try {
            await sendEmail({
                to: user.email,
                subject: "Your Password Reset OTP Code",
                text: `Your OTP for password reset is: ${otp}. It will expire in 10 minutes.`,
                html: emailHtml
            });
        } catch (emailErr) {
            console.error("OTP Email Delivery Error:", emailErr.message || emailErr);
            // Fail closed in production: if mail is misconfigured, log it server
            // side but keep the public response generic.
            if (process.env.NODE_ENV === "production") {
                return res.status(200).json(genericResponse);
            }
        }

        const response = {
            success: genericResponse.success,
            message: genericResponse.message
        };

        // Convenience only for local development with no SMTP configured.
        if (process.env.NODE_ENV !== "production" && (!process.env.EMAIL_USER || !process.env.EMAIL_PASS)) {
            response.devOtp = otp;
        }

        res.status(200).json(response);

    } catch (error) {
        console.error("Forgot Password Error:", error);
        res.status(500).json({
            success: false,
            message: "Error sending OTP. Please try again."
        });
    }
};

// 4. VERIFY OTP
const verifyOtp = async (req, res) => {
    try {
        const { email, otp } = req.body;

        if (!email || !otp) {
            return res.status(400).json({
                success: false,
                message: "Email and OTP are required"
            });
        }

        if (typeof email !== "string") {
            return res.status(400).json({
                success: false,
                message: "Invalid email format"
            });
        }

        const cleanOtp = String(otp).trim();
        if (!/^\d{6}$/.test(cleanOtp)) {
            return res.status(400).json({
                success: false,
                message: "Invalid OTP code"
            });
        }

        const normalizedEmail = email.toLowerCase().trim();
        // otp and otpExpiresAt are select:false so they never leak by default.
        const user = await User.findOne({ email: normalizedEmail }).select("+otp +otpExpiresAt");

        if (!user) {
            return res.status(404).json({
                success: false,
                message: "User not found"
            });
        }

        // Check expiry before comparing the code so expired codes are useless
        // even if they happen to match.
        if (!user.otp || !user.otpExpiresAt || new Date(user.otpExpiresAt) < new Date()) {
            return res.status(400).json({
                success: false,
                message: "OTP has expired. Please request a new one."
            });
        }

        // Check if OTP matches
        if (user.otp !== cleanOtp) {
            user.otpAttempts = (user.otpAttempts || 0) + 1;
            if (user.otpAttempts >= 5) {
                user.otp = null;
                user.otpExpiresAt = null;
                user.otpAttempts = 0;
                await user.save();
                return res.status(400).json({
                    success: false,
                    message: "Too many failed attempts. This OTP has been invalidated. Please request a new one."
                });
            }
            await user.save();
            return res.status(400).json({
                success: false,
                message: "Invalid OTP code"
            });
        }

        res.status(200).json({
            success: true,
            message: "OTP verified successfully"
        });

    } catch (error) {
        console.error("Verify OTP Error:", error);
        res.status(500).json({
            success: false,
            message: "Internal Server Error"
        });
    }
};

// 5. RESET PASSWORD
const resetPassword = async (req, res) => {
    try {
        const { email, otp, newPassword } = req.body;

        if (!email || !otp || !newPassword) {
            return res.status(400).json({
                success: false,
                message: "Email, OTP, and new password are required"
            });
        }

        if (typeof email !== "string" || typeof newPassword !== "string") {
            return res.status(400).json({
                success: false,
                message: "Invalid input types"
            });
        }

        const passwordError = validatePassword(newPassword);
        if (passwordError) {
            return res.status(400).json({
                success: false,
                message: passwordError
            });
        }

        const cleanOtp = String(otp).trim();
        if (!/^\d{6}$/.test(cleanOtp)) {
            return res.status(400).json({
                success: false,
                message: "Invalid OTP code"
            });
        }

        const normalizedEmail = email.toLowerCase().trim();
        const user = await User.findOne({ email: normalizedEmail }).select("+otp +otpExpiresAt");

        if (!user) {
            return res.status(404).json({
                success: false,
                message: "User not found"
            });
        }

        // Demo accounts are read-only. forgotPassword never issues them an
        // OTP, but refuse outright in case one is still stored from a previous
        // deployment.
        if (user.isDemo && process.env.DEMO_READ_ONLY !== "false") {
            return res.status(403).json({
                success: false,
                message: "Demo accounts cannot be modified."
            });
        }

        // Validate expiry before comparing the code.
        if (!user.otp || !user.otpExpiresAt || new Date(user.otpExpiresAt) < new Date()) {
            return res.status(400).json({
                success: false,
                message: "OTP has expired. Please request a new one."
            });
        }

        // Validate OTP
        if (user.otp !== cleanOtp) {
            user.otpAttempts = (user.otpAttempts || 0) + 1;
            if (user.otpAttempts >= 5) {
                user.otp = null;
                user.otpExpiresAt = null;
                user.otpAttempts = 0;
                await user.save();
                return res.status(400).json({
                    success: false,
                    message: "Too many failed attempts. This OTP has been invalidated. Please request a new one."
                });
            }
            await user.save();
            return res.status(400).json({
                success: false,
                message: "Invalid OTP code"
            });
        }

        // Hash new password. Increment tokenVersion so every existing session
        // for this user is invalidated immediately after a reset.
        const hashedPassword = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);

        user.password = hashedPassword;
        user.otp = null;
        user.otpExpiresAt = null;
        user.otpAttempts = 0;
        user.tokenVersion = (user.tokenVersion || 0) + 1;
        await user.save();

        // A reset signs out every device, including any stolen refresh token.
        await revokeAllRefreshTokensForUser(user._id);
        res.clearCookie(COOKIE_NAME, getClearRefreshCookieOptions());

        res.status(200).json({
            success: true,
            message: "Password reset successfully! You can now log in with your new password."
        });

    } catch (error) {
        console.error("Reset Password Error:", error);
        res.status(500).json({
            success: false,
            message: "Internal Server Error"
        });
    }
};

// 6. GET USER PROFILE (PROTECTED ROUTE)
const getProfile = async (req, res) => {
    try {
        const userId = req.user.id;

        if (!mongoose.Types.ObjectId.isValid(userId)) {
            return res.status(401).json({
                success: false,
                message: "Session expired or invalid token. Please sign in again."
            });
        }

        const user = await User.findById(userId).lean();

        if (!user) {
            return res.status(404).json({
                success: false,
                message: "User not found"
            });
        }

        res.status(200).json({
            success: true,
            user: {
                id: user._id,
                name: user.name,
                email: user.email,
                role: user.role || "user",
                isActive: user.isActive !== false,
                isDemo: Boolean(user.isDemo),
                created_at: user.createdAt,
                lastLogin: user.lastLogin,
                lastLoginIp: user.lastLoginIp,
                lastLoginDevice: user.lastLoginDevice
            }
        });

    } catch (error) {
        console.error("Profile Error:", error);
        res.status(500).json({
            success: false,
            message: "Internal Server Error"
        });
    }
};

// 7. UPDATE PROFILE (PROTECTED ROUTE)
const updateProfile = async (req, res) => {
    try {
        const userId = req.user.id;
        const { name } = req.body;

        if (!name || typeof name !== "string") {
            return res.status(400).json({
                success: false,
                message: "Valid name is required"
            });
        }

        const trimmedName = name.trim();
        if (trimmedName.length === 0 || trimmedName.length > 100) {
            return res.status(400).json({
                success: false,
                message: "Name must be between 1 and 100 characters"
            });
        }

        // Reject HTML delimiters at the boundary. Client output escaping is
        // still applied everywhere this name is rendered.
        if (/[<>]/.test(trimmedName)) {
            return res.status(400).json({
                success: false,
                message: "Name contains invalid characters"
            });
        }

        const user = await User.findById(userId);
        if (!user) {
            return res.status(404).json({
                success: false,
                message: "User not found"
            });
        }

        user.name = trimmedName;
        await user.save();

        res.status(200).json({
            success: true,
            message: "Profile updated successfully",
            user: {
                id: user._id,
                name: user.name,
                email: user.email,
                role: user.role || "user"
            }
        });

    } catch (error) {
        console.error("Update Profile Error:", error);
        res.status(500).json({
            success: false,
            message: "Internal Server Error"
        });
    }
};

// 8. CHANGE PASSWORD (PROTECTED ROUTE)
const changePassword = async (req, res) => {
    try {
        const userId = req.user.id;
        const { currentPassword, newPassword } = req.body;

        if (!currentPassword || !newPassword) {
            return res.status(400).json({
                success: false,
                message: "Current password and new password are required"
            });
        }

        if (typeof currentPassword !== "string" || typeof newPassword !== "string") {
            return res.status(400).json({
                success: false,
                message: "Invalid input types"
            });
        }

        const passwordError = validatePassword(newPassword);
        if (passwordError) {
            return res.status(400).json({
                success: false,
                message: passwordError
            });
        }

        const user = await User.findById(userId).select("+password");
        if (!user) {
            return res.status(404).json({
                success: false,
                message: "User not found"
            });
        }

        if (!user.password) {
            return res.status(400).json({
                success: false,
                message: "Unable to verify the current password. Please reset your password."
            });
        }

        const isCurrentCorrect = await bcrypt.compare(currentPassword, user.password);
        if (!isCurrentCorrect) {
            return res.status(401).json({
                success: false,
                message: "Current password is incorrect"
            });
        }

        const isSame = await bcrypt.compare(newPassword, user.password);
        if (isSame) {
            return res.status(400).json({
                success: false,
                message: "New password must be different from current password"
            });
        }

        // Increment tokenVersion to invalidate every previously issued access
        // token, revoke all refresh sessions, then hand the current client a
        // fresh pair so it stays signed in.
        user.password = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);
        user.tokenVersion = (user.tokenVersion || 0) + 1;
        await user.save();

        await revokeAllRefreshTokensForUser(user._id);
        const token = signToken(user);
        const refreshToken = await issueRefreshToken(user, req);

        res.cookie(COOKIE_NAME, refreshToken, getRefreshCookieOptions());

        res.status(200).json({
            success: true,
            message: "Password changed successfully! Other sessions have been signed out.",
            token,
            user: serializeUser(user)
        });

    } catch (error) {
        console.error("Change Password Error:", error);
        res.status(500).json({
            success: false,
            message: "Internal Server Error"
        });
    }
};

// 9. GET SESSIONS & AUDIT LOG (PROTECTED ROUTE)
const getSessions = async (req, res) => {
    try {
        const userId = req.user.id;
        const user = await User.findById(userId).select("lastLogin lastLoginIp lastLoginDevice loginHistory").lean();

        if (!user) {
            return res.status(404).json({
                success: false,
                message: "User not found"
            });
        }

        // trust proxy is configured in server.js, so req.ip is the client IP
        // (not a spoofable raw X-Forwarded-For header).
        const clientIp = req.ip || "unknown";
        const clientDevice = req.headers["user-agent"] ? req.headers["user-agent"].substring(0, 80) : "Browser";

        res.status(200).json({
            success: true,
            currentSession: {
                ip: clientIp,
                device: clientDevice,
                activeSince: user.lastLogin || new Date()
            },
            history: user.loginHistory || []
        });

    } catch (error) {
        console.error("Get Sessions Error:", error);
        res.status(500).json({
            success: false,
            message: "Internal Server Error"
        });
    }
};

module.exports = {
    register,
    login,
    refreshSession,
    logout,
    forgotPassword,
    verifyOtp,
    resetPassword,
    getProfile,
    updateProfile,
    changePassword,
    getSessions
};