const express = require("express");
const {
    getStats,
    getAllUsers,
    updateUserRole,
    toggleUserStatus,
    deleteUser,
    getAuditLogs
} = require("../controllers/adminController");
const authMiddleware = require("../middleware/authMiddleware");
const { authorizeRoles } = require("../middleware/roleMiddleware");
const demoReadOnly = require("../middleware/demoMiddleware");

const router = express.Router();

// All Admin routes require a valid JWT AND the 'admin' role
router.use(authMiddleware);
router.use(authorizeRoles("admin"));

// 1. System Statistics
router.get("/stats", getStats);

// 2. User Management
router.get("/users", getAllUsers);
router.patch("/users/:id/role", demoReadOnly, updateUserRole);
router.patch("/users/:id/status", demoReadOnly, toggleUserStatus);
router.delete("/users/:id", demoReadOnly, deleteUser);

// 3. Security Audit Logs
router.get("/audit-logs", getAuditLogs);

module.exports = router;
