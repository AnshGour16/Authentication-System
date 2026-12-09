const path = require("path");
const crypto = require("crypto");
require("dotenv").config({ path: path.join(__dirname, ".env") });
require("dotenv").config();
const bcrypt = require("bcrypt");
const User = require("./models/User");
const connectDB = require("./config/db");

const BCRYPT_ROUNDS = 12;

/**
 * Seeds the public demo. Every account created here is flagged isDemo, which
 * means:
 *   - the API treats it as read-only, and
 *   - a demo admin can only see other demo accounts.
 *
 * Real admins should be provisioned separately with strong, non-public
 * credentials. Run this against a demo database only.
 *
 * Override the two login accounts with SEED_ADMIN_EMAIL / SEED_ADMIN_PASSWORD /
 * SEED_USER_EMAIL / SEED_USER_PASSWORD in the environment.
 */
const demoDirectory = [
    {
        name: "Aarav Mehta",
        email: "aarav.mehta@example.com",
        isActive: true,
        ip: "203.0.113.24",
        device: "Chrome on Windows",
        hoursAgo: 2,
        failedHoursAgo: 26
    },
    {
        name: "Priya Sharma",
        email: "priya.sharma@example.com",
        isActive: true,
        ip: "198.51.100.17",
        device: "Safari on macOS",
        hoursAgo: 5,
        failedHoursAgo: 30
    },
    {
        name: "Rohan Verma",
        email: "rohan.verma@example.com",
        isActive: true,
        ip: "203.0.113.88",
        device: "Firefox on Ubuntu",
        hoursAgo: 9,
        failedHoursAgo: 48
    },
    {
        name: "Ananya Iyer",
        email: "ananya.iyer@example.com",
        isActive: true,
        ip: "192.0.2.44",
        device: "Edge on Windows",
        hoursAgo: 14,
        failedHoursAgo: 52
    },
    {
        name: "Kabir Nair",
        email: "kabir.nair@example.com",
        isActive: false,
        ip: "198.51.100.201",
        device: "Chrome on Android",
        hoursAgo: 72,
        failedHoursAgo: 70
    },
    {
        name: "Meera Kapoor",
        email: "meera.kapoor@example.com",
        isActive: true,
        ip: "203.0.113.150",
        device: "Safari on iOS",
        hoursAgo: 20,
        failedHoursAgo: 44
    },
    {
        name: "Dev Malhotra",
        email: "dev.malhotra@example.com",
        isActive: true,
        ip: "192.0.2.77",
        device: "Chrome on Windows",
        hoursAgo: 28,
        failedHoursAgo: 60
    },
    {
        name: "Ishita Rao",
        email: "ishita.rao@example.com",
        isActive: true,
        ip: "198.51.100.63",
        device: "Firefox on Windows",
        hoursAgo: 36,
        failedHoursAgo: 12,
        locked: true
    }
];

const hoursAgoDate = (hours) => new Date(Date.now() - hours * 60 * 60 * 1000);

async function seed() {
    try {
        await connectDB();
        console.log("Connected to MongoDB for seeding...");

        // 1. Demo administrator login account
        const adminEmail = process.env.SEED_ADMIN_EMAIL || "admin@demo.com";
        const adminPassword = process.env.SEED_ADMIN_PASSWORD || "AdminPass123!";
        const existingAdmin = await User.findOne({ email: adminEmail });
        if (!existingAdmin) {
            const hashedPassword = await bcrypt.hash(adminPassword, BCRYPT_ROUNDS);
            await User.create({
                name: "Demo Administrator",
                email: adminEmail,
                password: hashedPassword,
                role: "admin",
                isActive: true,
                isDemo: true,
                emailVerified: true
            });
            console.log(`Demo admin account created: ${adminEmail}`);
        } else {
            let updated = false;
            if (existingAdmin.role !== "admin") {
                existingAdmin.role = "admin";
                updated = true;
            }
            if (existingAdmin.emailVerified !== true) {
                existingAdmin.emailVerified = true;
                updated = true;
            }
            if (existingAdmin.isActive === false) {
                existingAdmin.isActive = true;
                updated = true;
            }
            if (!existingAdmin.isDemo) {
                existingAdmin.isDemo = true;
                updated = true;
            }
            if (existingAdmin.lockUntil) {
                existingAdmin.lockUntil = null;
                existingAdmin.loginAttempts = 0;
                updated = true;
            }
            if (updated) await existingAdmin.save();
            console.log(`Demo admin account verified & active: ${adminEmail}`);
        }

        // 2. Demo standard-user login account
        const userEmail = process.env.SEED_USER_EMAIL || "user@demo.com";
        const userPassword = process.env.SEED_USER_PASSWORD || "UserPass123!";
        const existingUser = await User.findOne({ email: userEmail });
        if (!existingUser) {
            const hashedPassword = await bcrypt.hash(userPassword, BCRYPT_ROUNDS);
            await User.create({
                name: "Demo Standard User",
                email: userEmail,
                password: hashedPassword,
                role: "user",
                isActive: true,
                isDemo: true,
                emailVerified: true
            });
            console.log(`Demo user account created: ${userEmail}`);
        } else {
            let updated = false;
            if (existingUser.isActive === false) {
                existingUser.isActive = true;
                updated = true;
            }
            if (existingUser.emailVerified !== true) {
                existingUser.emailVerified = true;
                updated = true;
            }
            if (!existingUser.isDemo) {
                existingUser.isDemo = true;
                updated = true;
            }
            if (existingUser.lockUntil) {
                existingUser.lockUntil = null;
                existingUser.loginAttempts = 0;
                updated = true;
            }
            if (updated) await existingUser.save();
            console.log(`Demo user account verified & active: ${userEmail}`);
        }

        // 3. Fake directory rows so the admin table and audit log look real.
        // Their password is random and discarded: nobody can sign in as them.
        const unusablePasswordHash = await bcrypt.hash(
            crypto.randomBytes(32).toString("hex"),
            BCRYPT_ROUNDS
        );

        let created = 0;
        for (const entry of demoDirectory) {
            const existing = await User.findOne({ email: entry.email });
            const lastLogin = hoursAgoDate(entry.hoursAgo);
            const loginHistory = [
                {
                    timestamp: lastLogin,
                    ip: entry.ip,
                    device: entry.device,
                    status: "success"
                },
                {
                    timestamp: hoursAgoDate(entry.failedHoursAgo),
                    ip: entry.ip,
                    device: entry.device,
                    status: "failed"
                }
            ];
            const lockUntil = entry.locked ? new Date(Date.now() + 15 * 60 * 1000) : null;

            if (!existing) {
                await User.create({
                    name: entry.name,
                    email: entry.email,
                    password: unusablePasswordHash,
                    role: "user",
                    isActive: entry.isActive,
                    isDemo: true,
                    emailVerified: true,
                    lastLogin,
                    lastLoginIp: entry.ip,
                    lastLoginDevice: entry.device,
                    loginHistory,
                    lockUntil
                });
                created += 1;
            } else {
                // Keep the demo directory deterministic on every seed.
                existing.name = entry.name;
                existing.isDemo = true;
                existing.isActive = entry.isActive;
                existing.emailVerified = true;
                existing.lastLogin = lastLogin;
                existing.lastLoginIp = entry.ip;
                existing.lastLoginDevice = entry.device;
                existing.loginHistory = loginHistory;
                existing.lockUntil = lockUntil;
                existing.loginAttempts = 0;
                await existing.save();
            }
        }

        console.log(`Demo directory ready: 2 login accounts + ${demoDirectory.length} fake users (${created} newly created).`);
        console.log("Database demo seeding complete!");
        process.exit(0);
    } catch (err) {
        console.error("Seeding error:", err);
        process.exit(1);
    }
}

seed();
