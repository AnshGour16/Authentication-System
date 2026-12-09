const mongoose = require("mongoose");

/**
 * Distributed rate-limit counters shared by every serverless instance.
 * A single atomic findOneAndUpdate with an aggregation pipeline both resets
 * expired windows and increments the current one, so concurrent lambdas cannot
 * each start their own private counter.
 */
const rateLimitCounterSchema = new mongoose.Schema(
    {
        key: {
            type: String,
            required: true,
            unique: true
        },
        count: {
            type: Number,
            default: 0
        },
        expiresAt: {
            type: Date,
            required: true
        }
    },
    {
        timestamps: { createdAt: true, updatedAt: false }
    }
);

rateLimitCounterSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model("RateLimitCounter", rateLimitCounterSchema);
