jest.mock("../../models/OtpToken", () => ({
    create: jest.fn(),
    updateMany: jest.fn(),
    findOne: jest.fn()
}));

jest.mock("../../models/EmailVerificationToken", () => ({
    create: jest.fn(),
    updateMany: jest.fn(),
    findOne: jest.fn()
}));

jest.mock("../../models/RateLimitCounter", () => ({
    findOneAndUpdate: jest.fn(),
    updateOne: jest.fn(),
    deleteOne: jest.fn(),
    deleteMany: jest.fn()
}));

const OtpToken = require("../../models/OtpToken");
const EmailVerificationToken = require("../../models/EmailVerificationToken");
const RateLimitCounter = require("../../models/RateLimitCounter");
const {
    hashOtp,
    issueOtp,
    verifyOtpCode,
    OTP_TTL_MS,
    OTP_MAX_ATTEMPTS
} = require("../../utils/otp");
const {
    hashEmailVerificationToken,
    issueEmailVerificationToken,
    consumeEmailVerificationToken,
    isEmailVerificationRequired
} = require("../../utils/emailVerification");
const MongoRateLimitStore = require("../../utils/mongoRateLimitStore");

const userId = "671ad89e7f3a9b1c2d3e4f5a";
const user = { _id: userId };

describe("OTP utility", () => {
    beforeAll(() => {
        process.env.OTP_HASH_SECRET = "unit_test_otp_pepper";
    });

    beforeEach(() => {
        jest.clearAllMocks();
        OtpToken.updateMany.mockResolvedValue({ modifiedCount: 0 });
        OtpToken.create.mockResolvedValue({});
    });

    it("stores only a keyed digest, never the six-digit code", async () => {
        const code = await issueOtp(user, { ip: "203.0.113.7", headers: { "user-agent": "jest" } });

        expect(code).toMatch(/^\d{6}$/);

        const created = OtpToken.create.mock.calls[0][0];
        expect(created.tokenHash).toBe(hashOtp(userId, code));
        expect(created.tokenHash).toMatch(/^[a-f0-9]{64}$/);
        expect(created.tokenHash).not.toBe(code);
        expect(created.expiresAt.getTime()).toBeGreaterThan(Date.now() + OTP_TTL_MS - 5000);
        expect(created.maxAttempts).toBe(OTP_MAX_ATTEMPTS);

        // A new code invalidates any older live code first.
        expect(OtpToken.updateMany).toHaveBeenCalledWith(
            { user: userId, purpose: "password_reset", consumedAt: null },
            expect.objectContaining({ $set: expect.any(Object) })
        );
    });

    it("rejects an expired record and consumes it", async () => {
        const record = {
            tokenHash: hashOtp(userId, "123456"),
            expiresAt: new Date(Date.now() - 1000),
            attempts: 0,
            maxAttempts: 5,
            consumedAt: null,
            save: jest.fn().mockResolvedValue(true)
        };
        OtpToken.findOne.mockReturnValue({ sort: jest.fn().mockResolvedValue(record) });

        const result = await verifyOtpCode(user, "123456");

        expect(result).toEqual({ ok: false, reason: "expired" });
        expect(record.consumedAt).toBeInstanceOf(Date);
    });

    it("counts a wrong code and invalidates after the attempt cap", async () => {
        const record = {
            tokenHash: hashOtp(userId, "123456"),
            expiresAt: new Date(Date.now() + 60 * 1000),
            attempts: 4,
            maxAttempts: 5,
            consumedAt: null,
            save: jest.fn().mockResolvedValue(true)
        };
        OtpToken.findOne.mockReturnValue({ sort: jest.fn().mockResolvedValue(record) });

        const result = await verifyOtpCode(user, "000000");

        expect(result.ok).toBe(false);
        expect(result.reason).toBe("too_many");
        expect(record.consumedAt).toBeInstanceOf(Date);
    });

    it("accepts the correct code and consumes it when requested", async () => {
        const record = {
            tokenHash: hashOtp(userId, "654321"),
            expiresAt: new Date(Date.now() + 60 * 1000),
            attempts: 0,
            maxAttempts: 5,
            consumedAt: null,
            verifiedAt: null,
            save: jest.fn().mockResolvedValue(true)
        };
        OtpToken.findOne.mockReturnValue({ sort: jest.fn().mockResolvedValue(record) });

        const result = await verifyOtpCode(user, "654321", { consume: true });

        expect(result.ok).toBe(true);
        expect(record.consumedAt).toBeInstanceOf(Date);
        expect(record.verifiedAt).toBeInstanceOf(Date);
    });
});

describe("Email verification utility", () => {
    beforeEach(() => {
        jest.clearAllMocks();
        EmailVerificationToken.updateMany.mockResolvedValue({ modifiedCount: 0 });
        EmailVerificationToken.create.mockResolvedValue({});
    });

    it("defaults to enforced only in production", () => {
        const originalNodeEnv = process.env.NODE_ENV;
        const originalFlag = process.env.EMAIL_VERIFICATION_REQUIRED;

        try {
            process.env.NODE_ENV = "test";
            delete process.env.EMAIL_VERIFICATION_REQUIRED;
            expect(isEmailVerificationRequired()).toBe(false);

            process.env.EMAIL_VERIFICATION_REQUIRED = "true";
            expect(isEmailVerificationRequired()).toBe(true);

            process.env.NODE_ENV = "production";
            delete process.env.EMAIL_VERIFICATION_REQUIRED;
            expect(isEmailVerificationRequired()).toBe(true);

            process.env.EMAIL_VERIFICATION_REQUIRED = "false";
            expect(isEmailVerificationRequired()).toBe(false);
        } finally {
            process.env.NODE_ENV = originalNodeEnv;
            if (originalFlag === undefined) {
                delete process.env.EMAIL_VERIFICATION_REQUIRED;
            } else {
                process.env.EMAIL_VERIFICATION_REQUIRED = originalFlag;
            }
        }
    });

    it("stores a SHA-256 digest of the emailed token", async () => {
        const rawToken = await issueEmailVerificationToken(user);

        expect(rawToken).toEqual(expect.any(String));
        const created = EmailVerificationToken.create.mock.calls[0][0];
        expect(created.tokenHash).toBe(hashEmailVerificationToken(rawToken));
        expect(created.tokenHash).not.toBe(rawToken);
    });

    it("returns the owning user for a live token and null for an expired one", async () => {
        const liveRecord = {
            user: userId,
            expiresAt: new Date(Date.now() + 60 * 1000),
            consumedAt: null,
            save: jest.fn().mockResolvedValue(true)
        };
        EmailVerificationToken.findOne.mockResolvedValue(liveRecord);

        await expect(consumeEmailVerificationToken("raw-token")).resolves.toBe(userId);
        expect(liveRecord.consumedAt).toBeInstanceOf(Date);

        const expiredRecord = {
            user: userId,
            expiresAt: new Date(Date.now() - 1000),
            consumedAt: null,
            save: jest.fn().mockResolvedValue(true)
        };
        EmailVerificationToken.findOne.mockResolvedValue(expiredRecord);

        await expect(consumeEmailVerificationToken("old-token")).resolves.toBeNull();
        expect(expiredRecord.consumedAt).toBeInstanceOf(Date);
    });
});

describe("MongoDB rate-limit store", () => {
    const originalError = console.error;

    beforeEach(() => {
        jest.clearAllMocks();
        console.error = jest.fn();
        RateLimitCounter.updateOne.mockResolvedValue({ modifiedCount: 1 });
        RateLimitCounter.deleteOne.mockResolvedValue({ deletedCount: 1 });
        RateLimitCounter.deleteMany.mockResolvedValue({ deletedCount: 1 });
    });

    afterAll(() => {
        console.error = originalError;
    });

    it("is marked as a shared (non-local) store and namespaces its keys", async () => {
        const store = new MongoRateLimitStore({ prefix: "unit:", windowMs: 60 * 1000 });
        expect(store.localKeys).toBe(false);

        const resetTime = new Date(Date.now() + 60 * 1000);
        RateLimitCounter.findOneAndUpdate.mockResolvedValue({ count: 3, expiresAt: resetTime });

        const result = await store.increment("203.0.113.9");

        expect(RateLimitCounter.findOneAndUpdate).toHaveBeenCalledWith(
            { key: "unit:203.0.113.9" },
            expect.any(Array),
            expect.objectContaining({ upsert: true, returnDocument: "after" })
        );
        expect(result.totalHits).toBe(3);
        expect(result.resetTime).toBe(resetTime);
    });

    it("retries once when two first requests race on the upsert", async () => {
        const store = new MongoRateLimitStore({ prefix: "unit:" });
        RateLimitCounter.findOneAndUpdate
            .mockRejectedValueOnce(Object.assign(new Error("duplicate"), { code: 11000 }))
            .mockResolvedValueOnce({ count: 2, expiresAt: new Date(Date.now() + 1000) });

        const result = await store.increment("key");

        expect(RateLimitCounter.findOneAndUpdate).toHaveBeenCalledTimes(2);
        expect(result.totalHits).toBe(2);
    });

    it("decrements and resets namespaced keys", async () => {
        const store = new MongoRateLimitStore({ prefix: "unit:" });

        await store.decrement("key");
        expect(RateLimitCounter.updateOne).toHaveBeenCalledWith(
            { key: "unit:key", count: { $gt: 0 } },
            { $inc: { count: -1 } }
        );

        await store.resetKey("key");
        expect(RateLimitCounter.deleteOne).toHaveBeenCalledWith({ key: "unit:key" });

        await store.resetAll();
        expect(RateLimitCounter.deleteMany).toHaveBeenCalledWith(
            expect.objectContaining({ key: expect.any(RegExp) })
        );
    });
});
