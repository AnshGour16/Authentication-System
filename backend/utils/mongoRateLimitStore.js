const RateLimitCounter = require("../models/RateLimitCounter");

/**
 * express-rate-limit v8 store backed by MongoDB.
 *
 * Each limiter gets its own instance and prefix. Counters are shared across
 * every serverless lambda, so a client cannot multiply its allowance by
 * hitting different instances. The TTL index removes expired windows.
 */
class MongoRateLimitStore {
    constructor({ prefix = "rl:", windowMs = 15 * 60 * 1000 } = {}) {
        this.prefix = prefix;
        this.windowMs = windowMs;
        // Counters live in a shared database, not in this process's memory.
        this.localKeys = false;
    }

    init(options = {}) {
        if (Number.isFinite(options.windowMs) && options.windowMs > 0) {
            this.windowMs = options.windowMs;
        }
    }

    keyFor(key) {
        return `${this.prefix}${key}`;
    }

    async increment(key, retried = false) {
        const now = new Date();
        const resetTime = new Date(now.getTime() + this.windowMs);

        try {
            const doc = await RateLimitCounter.findOneAndUpdate(
                { key: this.keyFor(key) },
                [
                    {
                        $set: {
                            count: {
                                $cond: [
                                    { $gt: ["$expiresAt", now] },
                                    { $add: [{ $ifNull: ["$count", 0] }, 1] },
                                    1
                                ]
                            },
                            expiresAt: {
                                $cond: [
                                    { $gt: ["$expiresAt", now] },
                                    "$expiresAt",
                                    resetTime
                                ]
                            }
                        }
                    }
                ],
                {
                    upsert: true,
                    returnDocument: "after",
                    projection: { count: 1, expiresAt: 1 }
                }
            );

            return {
                totalHits: doc && Number.isFinite(doc.count) ? doc.count : 1,
                resetTime: doc && doc.expiresAt ? doc.expiresAt : resetTime
            };
        } catch (error) {
            // A concurrent first request can lose the upsert race. Retry once
            // so the second request increments the winner's counter.
            if (error && error.code === 11000 && !retried) {
                return this.increment(key, true);
            }

            console.error("Rate limit store increment failed:", error.message || error);
            // Fail open: if the limiter store is unavailable, the API's own
            // database readiness check will decide whether the request runs.
            return { totalHits: 0, resetTime };
        }
    }

    async decrement(key) {
        try {
            await RateLimitCounter.updateOne(
                { key: this.keyFor(key), count: { $gt: 0 } },
                { $inc: { count: -1 } }
            );
        } catch (error) {
            console.error("Rate limit store decrement failed:", error.message || error);
        }
    }

    async resetKey(key) {
        try {
            await RateLimitCounter.deleteOne({ key: this.keyFor(key) });
        } catch (error) {
            console.error("Rate limit store reset failed:", error.message || error);
        }
    }

    async resetAll() {
        try {
            const escapedPrefix = this.prefix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
            await RateLimitCounter.deleteMany({ key: new RegExp(`^${escapedPrefix}`) });
        } catch (error) {
            console.error("Rate limit store resetAll failed:", error.message || error);
        }
    }
}

module.exports = MongoRateLimitStore;
