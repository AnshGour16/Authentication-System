const path = require("path");
require("dotenv").config({ path: path.join(__dirname, ".env") });
require("dotenv").config();
const express = require("express");
const cors = require("cors");
const cookieParser = require("cookie-parser");
const mongoose = require("mongoose");
const helmet = require("helmet");
const connectDB = require("./config/db");
const authRoutes = require("./routes/authRoutes");
const adminRoutes = require("./routes/adminRoutes");
const openapi = require("./openapi");
const { apiLimiter } = require("./middleware/rateLimiter");

const app = express();
const PORT = process.env.PORT || 5000;
const publicDir = path.join(__dirname, "..", "public");

// JEST_WORKER_ID is set by Jest even if a developer exported NODE_ENV
// globally. Treat it as test mode so importing the app can never connect to
// the production database or bind a port.
const isTestEnv = process.env.NODE_ENV === "test" || Boolean(process.env.JEST_WORKER_ID);

if (!process.env.JWT_SECRET) {
    console.error("FATAL: JWT_SECRET is not configured. Authentication will fail closed.");
}

// Vercel (and most reverse proxies) terminate TLS before forwarding the request.
// Without this, req.ip is the proxy address and IP-based security controls are useless.
app.set("trust proxy", 1);
app.disable("x-powered-by");

// Connect to MongoDB. Tests must connect explicitly to a throwaway database;
// importing the app must never reach production when running under Jest.
if (!isTestEnv) {
    connectDB();
}

// Security Headers
app.use(
    helmet({
        contentSecurityPolicy: {
            directives: {
                defaultSrc: ["'self'"],
                scriptSrc: ["'self'"],
                styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com", "https://cdn.jsdelivr.net"],
                fontSrc: ["'self'", "https://fonts.gstatic.com", "https://cdn.jsdelivr.net"],
                imgSrc: ["'self'", "data:"],
                connectSrc: ["'self'"],
                objectSrc: ["'none'"],
                baseUri: ["'self'"],
                formAction: ["'self'"],
                frameAncestors: ["'none'"]
            }
        },
        frameguard: { action: "deny" },
        referrerPolicy: { policy: "no-referrer" },
        crossOriginEmbedderPolicy: false
    })
);

// Helmet does not set Permissions-Policy. Set it here (not only in
// vercel.json) so it is present on every response, including function
// responses where Vercel's static header rules do not apply.
app.use((req, res, next) => {
    res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=()");
    next();
});

// CORS: same-origin by default. Add extra origins via CORS_ORIGINS (comma-separated).
const allowedOrigins = (process.env.CORS_ORIGINS || "")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);

app.use(
    cors({
        origin(origin, callback) {
            // No Origin header = same-origin, curl, or server-to-server.
            if (!origin) return callback(null, true);
            return callback(null, allowedOrigins.includes(origin));
        },
        methods: ["GET", "HEAD", "PUT", "PATCH", "POST", "DELETE", "OPTIONS"],
        allowedHeaders: ["Content-Type", "Authorization"],
        // Required for the httpOnly refresh cookie on allowlisted cross-origin
        // deployments. Same-origin requests do not need CORS at all.
        credentials: true,
        optionsSuccessStatus: 204
    })
);

app.use(express.json({ limit: "20kb" }));
app.use(express.urlencoded({ extended: true, limit: "20kb" }));
app.use(cookieParser());

// The OpenAPI document is static JSON; keep it available even while the
// database is reconnecting so operators can still read the API contract.
app.get("/api/docs.json", (req, res) => {
    res.json(openapi);
});

// API responses are user-specific and must never be reused from the browser
// cache. Without this, revalidated GETs can return 304 with no body, which
// leaves dashboards showing zeroed stats until a hard refresh.
app.use("/api", (req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
});

// General API Rate Limiting
app.use("/api", apiLimiter);

// Ensure MongoDB connection is ready for API calls
app.use("/api", async (req, res, next) => {
    // Tests manage their own connection explicitly; never auto-connect.
    if (isTestEnv) {
        return next();
    }

    if (mongoose.connection.readyState !== 1) {
        try {
            await connectDB();
        } catch (e) {
            // Handled below
        }
    }

    if (req.path === "/health") {
        return next();
    }

    if (mongoose.connection.readyState !== 1) {
        const dbError = typeof connectDB.getLastError === "function" ? connectDB.getLastError() : "Database disconnected";
        const payload = {
            success: false,
            message: "Database connection initializing. Please try again in a moment."
        };
        if (process.env.NODE_ENV !== "production") payload.detail = dbError;
        return res.status(503).json(payload);
    }
    next();
});

// API Routes
app.use("/api/auth", authRoutes);
app.use("/api/admin", adminRoutes);

// Health check / DB Test Route
app.get("/api/health", async (req, res) => {
    try {
        if (mongoose.connection.readyState !== 1 && !isTestEnv) {
            await connectDB();
        }
        const isConnected = mongoose.connection.readyState === 1;
        if (!isConnected) {
            const payload = {
                success: false,
                message: "Database connecting or disconnected",
                readyState: mongoose.connection.readyState
            };
            if (process.env.NODE_ENV !== "production") {
                payload.error = typeof connectDB.getLastError === "function" ? connectDB.getLastError() : null;
            }
            return res.status(503).json(payload);
        }
        res.json({
            success: true,
            message: "Authentication Server & MongoDB are running smoothly"
        });
    } catch (error) {
        console.error("Health check error:", error);
        res.status(500).json({
            success: false,
            message: "Health check failed"
        });
    }
});

// Unknown API routes must return JSON 404, never the SPA fallback.
app.use("/api", (req, res) => {
    res.status(404).json({
        success: false,
        message: "API endpoint not found"
    });
});

// Serve static frontend files (single source of truth: /public).
// Vendor assets are versioned libraries and can be cached; HTML must always
// revalidate so a deployment is visible immediately.
app.use(express.static(publicDir, {
    setHeaders(res, filePath) {
        if (filePath.includes(`${path.sep}vendor${path.sep}`)) {
            res.setHeader("Cache-Control", "public, max-age=604800");
        } else if (/\.(css|js)$/i.test(filePath)) {
            // Unhashed app assets must revalidate so a deployment is visible
            // immediately instead of serving hour-old JavaScript.
            res.setHeader("Cache-Control", "no-cache");
        } else if (/\.(svg|png|jpg|jpeg|gif|webp|woff2?|ttf|ico)$/i.test(filePath)) {
            res.setHeader("Cache-Control", "public, max-age=86400");
        } else {
            res.setHeader("Cache-Control", "no-cache");
        }
    }
}));

// Clean Multi-Page Friendly Routes
app.get("/login", (req, res) => res.sendFile(path.join(publicDir, "login.html")));
app.get("/register", (req, res) => res.sendFile(path.join(publicDir, "register.html")));
app.get("/forgot-password", (req, res) => res.sendFile(path.join(publicDir, "forgot-password.html")));
app.get("/verify-email", (req, res) => res.sendFile(path.join(publicDir, "verify-email.html")));
app.get("/accept-invite", (req, res) => res.sendFile(path.join(publicDir, "accept-invite.html")));
app.get("/dashboard", (req, res) => res.sendFile(path.join(publicDir, "dashboard.html")));
app.get("/admin", (req, res) => res.sendFile(path.join(publicDir, "admin.html")));
app.get("/docs", (req, res) => res.sendFile(path.join(publicDir, "docs.html")));
app.get("/api-docs", (req, res) => res.sendFile(path.join(publicDir, "swagger.html")));

// Fallback to index.html for unknown frontend routes
app.use((req, res) => {
    res.sendFile(path.join(publicDir, "index.html"));
});

// Start Server (only when not running automated tests and not on Vercel)
if (!isTestEnv && !process.env.VERCEL) {
    app.listen(PORT, () => {
        console.log(`🚀 Server running on http://localhost:${PORT}`);
    });
}

module.exports = app;
