const mongoose = require("mongoose");

const userSchema = new mongoose.Schema(
    {
        name: {
            type: String,
            required: [true, "Name is required"],
            trim: true,
            maxlength: [100, "Name cannot exceed 100 characters"]
        },
        email: {
            type: String,
            required: [true, "Email is required"],
            unique: true,
            lowercase: true,
            trim: true,
            maxlength: [255, "Email cannot exceed 255 characters"],
            match: [/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/, "Please provide a valid email address"]
        },
        password: {
            type: String,
            required: [true, "Password is required"],
            minlength: [8, "Password must be at least 8 characters long"],
            select: false
        },
        otp: {
            type: String,
            default: null,
            select: false
        },
        otpExpiresAt: {
            type: Date,
            default: null,
            select: false
        },
        otpAttempts: {
            type: Number,
            default: 0
        },
        role: {
            type: String,
            enum: ["user", "admin"],
            default: "user"
        },
        isActive: {
            type: Boolean,
            default: true
        },
        isDemo: {
            type: Boolean,
            default: false,
            index: true
        },
        tokenVersion: {
            type: Number,
            default: 0
        },
        loginAttempts: {
            type: Number,
            default: 0
        },
        lockUntil: {
            type: Date,
            default: null
        },
        lastLogin: {
            type: Date,
            default: null
        },
        lastLoginIp: {
            type: String,
            default: null
        },
        lastLoginDevice: {
            type: String,
            default: null
        },
        loginHistory: [
            {
                timestamp: { type: Date, default: Date.now },
                ip: { type: String, default: "unknown" },
                device: { type: String, default: "Unknown" },
                status: { type: String, enum: ["success", "failed"], default: "success" }
            }
        ]
    },
    {
        timestamps: true
    }
);

// Virtual or helper for compatibility if frontend expects id or created_at
userSchema.set("toJSON", {
    transform: (doc, ret) => {
        ret.id = ret._id;
        ret.created_at = ret.createdAt;
        // Defence in depth: never serialise credentials or reset secrets.
        delete ret.__v;
        delete ret.password;
        delete ret.otp;
        delete ret.otpExpiresAt;
        delete ret.otpAttempts;
        return ret;
    }
});

const User = mongoose.model("User", userSchema);

module.exports = User;
