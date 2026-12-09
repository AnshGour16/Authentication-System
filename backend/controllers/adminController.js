const mongoose = require("mongoose");
const User = require("../models/User");
const { revokeAllRefreshTokensForUser } = require("../utils/refreshToken");

// Escape user-supplied text before building a RegExp. Without this, input
// like ".*" or "(a+)+" becomes an expensive or unintended pattern.
const escapeRegex = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// 1. GET SYSTEM-WIDE ADMIN STATS
const getStats = async (req, res) => {
    try {
        // Demo admins must only see demo data. Real deployments keep the full
        // picture for real admins.
        const base = req.user.isDemo ? { isDemo: true } : {};
        const oneDayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);

        const [
            totalUsers,
            activeUsers,
            inactiveUsers,
            adminCount,
            newUsers24h,
            lockedUsers
        ] = await Promise.all([
            User.countDocuments(base),
            User.countDocuments({ ...base, isActive: { $ne: false } }),
            User.countDocuments({ ...base, isActive: false }),
            User.countDocuments({ ...base, role: "admin" }),
            User.countDocuments({ ...base, createdAt: { $gte: oneDayAgo } }),
            User.countDocuments({ ...base, lockUntil: { $gt: new Date() } })
        ]);

        res.status(200).json({
            success: true,
            stats: {
                totalUsers,
                activeUsers,
                inactiveUsers,
                adminCount,
                newUsers24h,
                lockedUsers
            }
        });
    } catch (error) {
        console.error("Admin GetStats Error:", error);
        res.status(500).json({
            success: false,
            message: "Internal Server Error fetching admin statistics"
        });
    }
};

// 2. GET ALL USERS (WITH SEARCH & FILTER)
const getAllUsers = async (req, res) => {
    try {
        const { search } = req.query;
        let query = {};

        // The public demo admin only sees demo users, never real accounts.
        if (req.user.isDemo) {
            query.isDemo = true;
        }

        if (search && typeof search === "string" && search.trim().length > 0) {
            const safeSearch = escapeRegex(search.trim()).slice(0, 100);
            const regex = new RegExp(safeSearch, "i");
            query.$or = [{ name: regex }, { email: regex }];
        }

        const users = await User.find(query)
            .select("-password -otp -otpExpiresAt")
            .sort({ createdAt: -1 })
            .limit(500)
            .lean();

        res.status(200).json({
            success: true,
            count: users.length,
            users: users.map(u => ({
                id: u._id,
                name: u.name,
                email: u.email,
                role: u.role || "user",
                isActive: u.isActive !== false,
                isDemo: Boolean(u.isDemo),
                isLocked: Boolean(u.lockUntil && new Date(u.lockUntil) > new Date()),
                lastLogin: u.lastLogin || null,
                lastLoginIp: u.lastLoginIp || null,
                lastLoginDevice: u.lastLoginDevice || null,
                createdAt: u.createdAt
            }))
        });
    } catch (error) {
        console.error("Admin GetAllUsers Error:", error);
        res.status(500).json({
            success: false,
            message: "Internal Server Error fetching users"
        });
    }
};

// 3. UPDATE USER ROLE (PROMOTE / DEMOTE)
const updateUserRole = async (req, res) => {
    try {
        const { id } = req.params;
        const { role } = req.body;

        if (!mongoose.Types.ObjectId.isValid(id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid User ID"
            });
        }

        if (!role || !["user", "admin"].includes(role)) {
            return res.status(400).json({
                success: false,
                message: "Role must be either 'user' or 'admin'"
            });
        }

        // Prevent self-demotion to avoid locking out the last admin
        if (id === req.user.id && role !== "admin") {
            return res.status(400).json({
                success: false,
                message: "You cannot demote yourself from Admin"
            });
        }

        const user = await User.findById(id);
        if (!user) {
            return res.status(404).json({
                success: false,
                message: "User not found"
            });
        }

        const roleChanged = user.role !== role;
        user.role = role;
        if (roleChanged) {
            // Invalidate the target's existing JWTs so a demotion or
            // promotion applies on their very next request.
            user.tokenVersion = (user.tokenVersion || 0) + 1;
        }
        await user.save();

        // Access tokens are rejected by tokenVersion, but refresh tokens are
        // only checked when exchanged. Revoke them so a demoted/promoted user
        // cannot silently mint a fresh access token with the old role.
        if (roleChanged) {
            await revokeAllRefreshTokensForUser(user._id);
        }

        res.status(200).json({
            success: true,
            message: `User role updated to ${role}`,
            user: {
                id: user._id,
                name: user.name,
                email: user.email,
                role: user.role
            }
        });
    } catch (error) {
        console.error("Admin UpdateRole Error:", error);
        res.status(500).json({
            success: false,
            message: "Internal Server Error updating user role"
        });
    }
};

// 4. TOGGLE USER ACTIVE / SUSPENDED STATUS
const toggleUserStatus = async (req, res) => {
    try {
        const { id } = req.params;
        const { isActive } = req.body;

        if (!mongoose.Types.ObjectId.isValid(id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid User ID"
            });
        }

        if (typeof isActive !== "boolean") {
            return res.status(400).json({
                success: false,
                message: "isActive must be a boolean (true or false)"
            });
        }

        // Prevent self-suspension
        if (id === req.user.id && !isActive) {
            return res.status(400).json({
                success: false,
                message: "You cannot deactivate your own administrative account"
            });
        }

        const user = await User.findById(id);
        if (!user) {
            return res.status(404).json({
                success: false,
                message: "User not found"
            });
        }

        user.isActive = isActive;
        // Any status change must invalidate outstanding tokens. This makes a
        // suspension bite immediately and keeps reactivated accounts from
        // reusing tokens issued before the suspension.
        user.tokenVersion = (user.tokenVersion || 0) + 1;
        // If re-activating, also clear any lockout
        if (isActive) {
            user.lockUntil = null;
            user.loginAttempts = 0;
        }
        await user.save();

        // Suspension and reactivation both bump tokenVersion. Refresh sessions
        // must be revoked as well, or a suspended user could keep rotating.
        await revokeAllRefreshTokensForUser(user._id);

        res.status(200).json({
            success: true,
            message: `User status changed to ${isActive ? "Active" : "Suspended"}`,
            user: {
                id: user._id,
                name: user.name,
                email: user.email,
                isActive: user.isActive
            }
        });
    } catch (error) {
        console.error("Admin ToggleStatus Error:", error);
        res.status(500).json({
            success: false,
            message: "Internal Server Error updating user status"
        });
    }
};

// 5. DELETE USER
const deleteUser = async (req, res) => {
    try {
        const { id } = req.params;

        if (!mongoose.Types.ObjectId.isValid(id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid User ID"
            });
        }

        // Prevent self-deletion
        if (id === req.user.id) {
            return res.status(400).json({
                success: false,
                message: "You cannot delete your own administrative account"
            });
        }

        const user = await User.findByIdAndDelete(id);
        if (!user) {
            return res.status(404).json({
                success: false,
                message: "User not found"
            });
        }

        // Removing the account must also remove its refresh sessions.
        await revokeAllRefreshTokensForUser(user._id);

        res.status(200).json({
            success: true,
            message: `User '${user.email}' deleted successfully`
        });
    } catch (error) {
        console.error("Admin DeleteUser Error:", error);
        res.status(500).json({
            success: false,
            message: "Internal Server Error deleting user"
        });
    }
};

// 6. GET SECURITY AUDIT LOGS
const getAuditLogs = async (req, res) => {
    try {
        // Collect latest login activities. Demo admins only see demo events.
        const query = { "loginHistory.0": { $exists: true } };
        if (req.user.isDemo) {
            query.isDemo = true;
        }

        const usersWithHistory = await User.find(query)
            .select("name email role isDemo loginHistory")
            .lean();

        let events = [];
        for (const u of usersWithHistory) {
            if (Array.isArray(u.loginHistory)) {
                for (const h of u.loginHistory) {
                    events.push({
                        userName: u.name,
                        userEmail: u.email,
                        role: u.role || "user",
                        timestamp: h.timestamp,
                        ip: h.ip,
                        device: h.device,
                        status: h.status
                    });
                }
            }
        }

        // Sort descending by event timestamp
        events.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
        events = events.slice(0, 50); // top 50 recent events

        res.status(200).json({
            success: true,
            count: events.length,
            events
        });
    } catch (error) {
        console.error("Admin AuditLogs Error:", error);
        res.status(500).json({
            success: false,
            message: "Internal Server Error fetching audit logs"
        });
    }
};

module.exports = {
    getStats,
    getAllUsers,
    updateUserRole,
    toggleUserStatus,
    deleteUser,
    getAuditLogs
};

