/**
 * Purges non-demo accounts from a demo database.
 *
 * The public demo must never contain real people's data. This script keeps
 * every account flagged isDemo: true and deletes everything else, so the
 * deployed database matches what the seed script creates.
 *
 * Safety:
 *   - Dry run by default. It only prints counts and masked sample emails.
 *   - Deleting requires BOTH the --apply flag and
 *     PURGE_CONFIRM=DELETE_NON_DEMO_USERS.
 *   - It never touches accounts with isDemo: true.
 *   - It refuses to run unless MONGO_URI is set explicitly.
 *
 * Usage (from backend/):
 *   node scripts/purge-non-demo.js
 *   PURGE_CONFIRM=DELETE_NON_DEMO_USERS node scripts/purge-non-demo.js --apply
 *
 * On PowerShell:
 *   $env:PURGE_CONFIRM='DELETE_NON_DEMO_USERS'; node scripts/purge-non-demo.js --apply
 */
const path = require("path");
require("dotenv").config({ path: path.join(__dirname, "..", ".env") });
require("dotenv").config();
const mongoose = require("mongoose");
const User = require("../models/User");

const CONFIRMATION = "DELETE_NON_DEMO_USERS";
const apply = process.argv.includes("--apply");

const maskEmail = (email) => {
    const [local, domain] = String(email || "").split("@");
    if (!domain) return "***";
    return `${local.slice(0, 1)}***@${domain}`;
};

async function main() {
    const mongoUri = process.env.MONGO_URI;
    if (!mongoUri) {
        console.error("Refusing to run: MONGO_URI is not set.");
        process.exit(1);
    }

    await mongoose.connect(mongoUri.trim(), { serverSelectionTimeoutMS: 8000 });
    const dbName = mongoose.connection.name;
    console.log(`Connected to database: ${dbName}`);

    const filter = { isDemo: { $ne: true } };
    const [total, demoCount, purgeCount] = await Promise.all([
        User.countDocuments(),
        User.countDocuments({ isDemo: true }),
        User.countDocuments(filter)
    ]);

    console.log(`Total accounts:      ${total}`);
    console.log(`Demo accounts (keep): ${demoCount}`);
    console.log(`Non-demo (purge):     ${purgeCount}`);

    if (purgeCount > 0) {
        const sample = await User.find(filter)
            .select("name email role isActive")
            .limit(10)
            .lean();
        console.log("Sample of non-demo accounts:");
        for (const user of sample) {
            const role = user.role || "user";
            console.log(`  - ${maskEmail(user.email)} (${role}${user.isActive === false ? ", suspended" : ""})`);
        }
    }

    if (!apply) {
        console.log("\nDry run only. Nothing was deleted.");
        console.log(`To delete these ${purgeCount} account(s), re-run with --apply and PURGE_CONFIRM=${CONFIRMATION}.`);
        await mongoose.disconnect();
        return;
    }

    if (process.env.PURGE_CONFIRM !== CONFIRMATION) {
        console.error(`\nRefusing to delete: set PURGE_CONFIRM=${CONFIRMATION} to confirm.`);
        await mongoose.disconnect();
        process.exit(1);
    }

    const result = await User.deleteMany(filter);
    console.log(`\nDeleted ${result.deletedCount} non-demo account(s). Demo accounts were not touched.`);
    console.log("Run `npm run seed` to restore the synthetic demo directory.");
    await mongoose.disconnect();
}

main().catch(async (error) => {
    console.error("Purge failed:", error.message);
    try {
        await mongoose.disconnect();
    } catch {
        // Ignore disconnect errors while reporting the original failure.
    }
    process.exit(1);
});
