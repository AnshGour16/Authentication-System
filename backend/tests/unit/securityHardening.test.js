const jwt = require("jsonwebtoken");

jest.mock("../../models/User", () => ({
    findOne: jest.fn(),
    create: jest.fn(),
    findById: jest.fn()
}));

jest.mock("bcrypt", () => ({
    hash: jest.fn(),
    compare: jest.fn()
}));

jest.mock("../../models/RefreshToken", () => ({
    create: jest.fn(),
    findOne: jest.fn(),
    findOneAndUpdate: jest.fn(),
    updateOne: jest.fn(),
    updateMany: jest.fn()
}));

// Audit writes are fire-and-forget from the controller's perspective. Mocking
// them keeps unit tests from buffering against a database that is not open.
jest.mock("../../utils/auditLog", () => ({
    recordAuditEvent: jest.fn().mockResolvedValue(undefined)
}));

const bcrypt = require("bcrypt");
const User = require("../../models/User");
const RefreshToken = require("../../models/RefreshToken");
const {
    register,
    login,
    refreshSession,
    logout
} = require("../../controllers/authController");
const { validatePassword } = require("../../utils/passwordPolicy");
const escapeHtml = require("../../utils/escapeHtml");
const { signToken, getJwtSecret } = require("../../utils/token");
const { hashRefreshToken } = require("../../utils/refreshToken");
const demoReadOnly = require("../../middleware/demoMiddleware");

const mockRes = () => {
    const res = {};
    res.status = jest.fn().mockReturnValue(res);
    res.json = jest.fn().mockReturnValue(res);
    res.cookie = jest.fn().mockReturnValue(res);
    res.clearCookie = jest.fn().mockReturnValue(res);
    return res;
};

describe("Password policy", () => {
    it("accepts a compliant password", () => {
        expect(validatePassword("StrongPass1!")).toBeNull();
    });

    it.each([
        ["short", "short1!", "at least 8"],
        ["missing lowercase", "ALLUPPER1!", "lowercase"],
        ["missing uppercase", "alllower1!", "uppercase"],
        ["missing number", "NoNumbers!", "number"],
        ["missing symbol", "NoSymbols1", "symbol"]
    ])("rejects a password %s", (_label, password, expected) => {
        const error = validatePassword(password);
        expect(error).not.toBeNull();
        expect(error).toContain(expected);
    });

    it("rejects non-string input", () => {
        expect(validatePassword({ $gt: "" })).toBe("Password must be a string");
    });
});

describe("escapeHtml", () => {
    it("escapes all HTML metacharacters", () => {
        expect(escapeHtml(`<img src="x" onerror='alert(1)'>&`))
            .toBe("&lt;img src=&quot;x&quot; onerror=&#39;alert(1)&#39;&gt;&amp;");
    });

    it("handles null and undefined", () => {
        expect(escapeHtml(null)).toBe("");
        expect(escapeHtml(undefined)).toBe("");
    });
});

describe("Token utility", () => {
    const originalSecret = process.env.JWT_SECRET;

    beforeAll(() => {
        process.env.JWT_SECRET = "unit_test_token_secret";
    });

    afterAll(() => {
        process.env.JWT_SECRET = originalSecret;
    });

    it("includes role, tokenVersion, and isDemo in the access token", () => {
        const token = signToken({
            _id: "671ad89e7f3a9b1c2d3e4f5a",
            email: "user@example.com",
            name: "Test User",
            role: "user",
            tokenVersion: 4,
            isDemo: true
        });

        const decoded = jwt.verify(token, "unit_test_token_secret");
        expect(decoded.role).toBe("user");
        expect(decoded.tokenVersion).toBe(4);
        expect(decoded.isDemo).toBe(true);
    });

    it("fails closed when JWT_SECRET is missing", () => {
        delete process.env.JWT_SECRET;
        expect(() => getJwtSecret()).toThrow("JWT_SECRET is not configured");
        process.env.JWT_SECRET = "unit_test_token_secret";
    });
});

describe("Demo read-only middleware", () => {
    const originalFlag = process.env.DEMO_READ_ONLY;

    afterEach(() => {
        process.env.DEMO_READ_ONLY = originalFlag;
    });

    it("blocks mutations from demo accounts", () => {
        const req = { user: { isDemo: true } };
        const res = mockRes();
        const next = jest.fn();

        demoReadOnly(req, res, next);

        expect(res.status).toHaveBeenCalledWith(403);
        expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ demoReadOnly: true }));
        expect(next).not.toHaveBeenCalled();
    });

    it("allows normal accounts", () => {
        const req = { user: { isDemo: false } };
        const res = mockRes();
        const next = jest.fn();

        demoReadOnly(req, res, next);

        expect(next).toHaveBeenCalledTimes(1);
    });

    it("can be disabled explicitly for a private deployment", () => {
        process.env.DEMO_READ_ONLY = "false";
        const req = { user: { isDemo: true } };
        const res = mockRes();
        const next = jest.fn();

        demoReadOnly(req, res, next);

        expect(next).toHaveBeenCalledTimes(1);
    });
});

describe("Registration hardening", () => {
    beforeEach(() => {
        jest.clearAllMocks();
        bcrypt.hash.mockResolvedValue("hashed_password");
    });

    it("ignores a role:admin payload and creates a standard user", async () => {
        User.findOne.mockResolvedValue(null);
        User.create.mockResolvedValue({ _id: "new-id", role: "user" });

        const req = {
            body: {
                name: "Eve Attacker",
                email: "eve@example.com",
                password: "StrongPass1!",
                role: "admin"
            }
        };
        const res = mockRes();

        await register(req, res);

        expect(User.create).toHaveBeenCalledWith(
            expect.objectContaining({ role: "user", email: "eve@example.com" })
        );
        expect(res.status).toHaveBeenCalledWith(201);
        expect(res.json).toHaveBeenCalledWith(
            expect.objectContaining({ success: true, role: "user" })
        );
    });

    it("rejects an XSS payload in the name before touching the database", async () => {
        const req = {
            body: {
                name: "<img src=x onerror=alert(1)>",
                email: "xss@example.com",
                password: "StrongPass1!"
            }
        };
        const res = mockRes();

        await register(req, res);

        expect(res.status).toHaveBeenCalledWith(400);
        expect(User.create).not.toHaveBeenCalled();
    });

    it("uses bcrypt cost 12", async () => {
        User.findOne.mockResolvedValue(null);
        User.create.mockResolvedValue({ _id: "new-id", role: "user" });

        await register({
            body: { name: "Eve", email: "eve2@example.com", password: "StrongPass1!" }
        }, mockRes());

        expect(bcrypt.hash).toHaveBeenCalledWith("StrongPass1!", 12);
    });
});

describe("Login hardening", () => {
    const originalSecret = process.env.JWT_SECRET;

    beforeAll(() => {
        process.env.JWT_SECRET = "unit_test_login_secret";
    });

    afterAll(() => {
        process.env.JWT_SECRET = originalSecret;
    });

    beforeEach(() => {
        jest.clearAllMocks();
        bcrypt.compare.mockResolvedValue(true);
        RefreshToken.create.mockResolvedValue({});
    });

    const buildUser = (overrides = {}) => ({
        _id: "671ad89e7f3a9b1c2d3e4f5a",
        name: "DB Name",
        email: "user@example.com",
        role: "user",
        isActive: true,
        isDemo: false,
        tokenVersion: 7,
        password: "hashed",
        loginAttempts: 0,
        lockUntil: null,
        loginHistory: [],
        save: jest.fn().mockResolvedValue(true),
        ...overrides
    });

    it("issues a token using the database role and tokenVersion", async () => {
        const user = buildUser();
        User.findOne.mockReturnValue({ select: jest.fn().mockResolvedValue(user) });

        const res = mockRes();
        await login({
            body: { email: "user@example.com", password: "StrongPass1!" },
            headers: { "user-agent": "jest" },
            ip: "203.0.113.9"
        }, res);

        expect(res.status).toHaveBeenCalledWith(200);
        const payload = res.json.mock.calls[0][0];
        const decoded = jwt.verify(payload.token, "unit_test_login_secret");

        expect(decoded.role).toBe("user");
        expect(decoded.tokenVersion).toBe(7);
        expect(payload.user.isDemo).toBe(false);
        expect(user.lastLoginIp).toBe("203.0.113.9");

        // Login must also open a refresh session: httpOnly cookie, hashed record.
        expect(res.cookie).toHaveBeenCalledWith(
            "refreshToken",
            expect.any(String),
            expect.objectContaining({ httpOnly: true, path: "/api/auth" })
        );
        expect(RefreshToken.create).toHaveBeenCalledWith(
            expect.objectContaining({
                user: user._id,
                tokenVersion: 7,
                tokenHash: expect.stringMatching(/^[a-f0-9]{64}$/)
            })
        );
    });

    it("blocks an unverified account when verification is enforced", async () => {
        const previous = process.env.EMAIL_VERIFICATION_REQUIRED;
        process.env.EMAIL_VERIFICATION_REQUIRED = "true";

        try {
            User.findOne.mockReturnValue({
                select: jest.fn().mockResolvedValue(buildUser({ emailVerified: false }))
            });

            const res = mockRes();
            await login({
                body: { email: "user@example.com", password: "StrongPass1!" },
                headers: { "user-agent": "jest" },
                ip: "203.0.113.9"
            }, res);

            expect(res.status).toHaveBeenCalledWith(403);
            expect(res.json).toHaveBeenCalledWith(
                expect.objectContaining({
                    code: "EMAIL_NOT_VERIFIED",
                    email: "user@example.com"
                })
            );
            expect(res.cookie).not.toHaveBeenCalled();
        } finally {
            if (previous === undefined) {
                delete process.env.EMAIL_VERIFICATION_REQUIRED;
            } else {
                process.env.EMAIL_VERIFICATION_REQUIRED = previous;
            }
        }
    });

    it("does not leak internal errors in the response", async () => {
        User.findOne.mockReturnValue({
            select: jest.fn().mockRejectedValue(new Error("connection string leaked"))
        });

        const res = mockRes();
        await login({ body: { email: "user@example.com", password: "StrongPass1!" }, headers: {} }, res);

        expect(res.status).toHaveBeenCalledWith(500);
        expect(res.json).toHaveBeenCalledWith({
            success: false,
            message: "Internal Server Error"
        });
    });
});

describe("Refresh session rotation", () => {
    const originalSecret = process.env.JWT_SECRET;

    beforeAll(() => {
        process.env.JWT_SECRET = "unit_test_refresh_secret";
    });

    afterAll(() => {
        process.env.JWT_SECRET = originalSecret;
    });

    beforeEach(() => {
        jest.clearAllMocks();
        RefreshToken.create.mockResolvedValue({});
        RefreshToken.updateOne.mockResolvedValue({});
        RefreshToken.updateMany.mockResolvedValue({});
    });

    const userId = "671ad89e7f3a9b1c2d3e4f5a";

    const buildUser = (overrides = {}) => ({
        _id: userId,
        name: "Refresh User",
        email: "refresh@example.com",
        role: "user",
        isActive: true,
        isDemo: false,
        tokenVersion: 7,
        lastLogin: new Date(),
        ...overrides
    });

    const buildRecord = (overrides = {}) => ({
        _id: "671ad89e7f3a9b1c2d3e4f5b",
        user: userId,
        tokenHash: hashRefreshToken("presented-token"),
        tokenVersion: 7,
        expiresAt: new Date(Date.now() + 60 * 1000),
        revokedAt: null,
        replacedByTokenHash: null,
        save: jest.fn().mockResolvedValue(true),
        ...overrides
    });

    const refreshRequest = (refreshToken = "presented-token") => ({
        cookies: refreshToken ? { refreshToken } : {},
        headers: { "user-agent": "jest" },
        ip: "203.0.113.9"
    });

    it("rejects a request without a refresh cookie", async () => {
        const res = mockRes();
        await refreshSession(refreshRequest(null), res);

        expect(res.status).toHaveBeenCalledWith(401);
        expect(RefreshToken.findOne).not.toHaveBeenCalled();
    });

    it("rejects an unknown refresh token and clears the cookie", async () => {
        RefreshToken.findOne.mockResolvedValue(null);

        const res = mockRes();
        await refreshSession(refreshRequest(), res);

        expect(res.status).toHaveBeenCalledWith(401);
        expect(res.clearCookie).toHaveBeenCalledWith("refreshToken", expect.any(Object));
    });

    it("rotates a valid token, stores only the new hash, and returns a fresh access token", async () => {
        const record = buildRecord();
        RefreshToken.findOne.mockResolvedValue(record);
        User.findById.mockResolvedValue(buildUser());
        RefreshToken.findOneAndUpdate.mockResolvedValue({ ...record, revokedAt: new Date() });

        const res = mockRes();
        await refreshSession(refreshRequest(), res);

        expect(res.status).toHaveBeenCalledWith(200);
        const payload = res.json.mock.calls[0][0];
        const decoded = jwt.verify(payload.token, "unit_test_refresh_secret");
        expect(decoded.tokenVersion).toBe(7);

        const cookieCall = res.cookie.mock.calls[0];
        expect(cookieCall[0]).toBe("refreshToken");
        const newRawToken = cookieCall[1];
        expect(newRawToken).not.toBe("presented-token");

        const update = RefreshToken.findOneAndUpdate.mock.calls[0];
        expect(update[0]).toEqual({ _id: record._id, revokedAt: null });
        expect(update[1].$set.replacedByTokenHash).toBe(hashRefreshToken(newRawToken));

        const created = RefreshToken.create.mock.calls[0][0];
        expect(created.tokenHash).toBe(hashRefreshToken(newRawToken));
        expect(created.tokenHash).not.toBe(record.tokenHash);
        expect(created.tokenVersion).toBe(7);
    });

    it("revokes every session when a rotated token is replayed after the grace window", async () => {
        RefreshToken.findOne.mockResolvedValue(buildRecord({
            revokedAt: new Date(Date.now() - 60 * 1000),
            replacedByTokenHash: "already-replaced"
        }));

        const res = mockRes();
        await refreshSession(refreshRequest(), res);

        expect(res.status).toHaveBeenCalledWith(401);
        expect(RefreshToken.updateMany).toHaveBeenCalledWith(
            { user: userId, revokedAt: null },
            expect.any(Object)
        );
        expect(res.clearCookie).toHaveBeenCalled();
    });

    it("tolerates a duplicate request inside the grace window without revoking the session", async () => {
        RefreshToken.findOne.mockResolvedValue(buildRecord({
            revokedAt: new Date(),
            replacedByTokenHash: "freshly-replaced"
        }));

        const res = mockRes();
        await refreshSession(refreshRequest(), res);

        expect(res.status).toHaveBeenCalledWith(401);
        expect(RefreshToken.updateMany).not.toHaveBeenCalled();
        // The winning request's cookie must survive for the shared tab jar.
        expect(res.clearCookie).not.toHaveBeenCalled();
    });

    it("does not clear the cookie when another request wins the rotation race", async () => {
        const record = buildRecord();
        RefreshToken.findOne.mockResolvedValue(record);
        User.findById.mockResolvedValue(buildUser());
        RefreshToken.findOneAndUpdate.mockResolvedValue(null);

        const res = mockRes();
        await refreshSession(refreshRequest(), res);

        expect(res.status).toHaveBeenCalledWith(401);
        expect(res.clearCookie).not.toHaveBeenCalled();
        expect(RefreshToken.create).not.toHaveBeenCalled();
    });

    it("rejects an expired refresh record", async () => {
        const record = buildRecord({ expiresAt: new Date(Date.now() - 1000) });
        RefreshToken.findOne.mockResolvedValue(record);

        const res = mockRes();
        await refreshSession(refreshRequest(), res);

        expect(res.status).toHaveBeenCalledWith(401);
        expect(record.save).toHaveBeenCalled();
        expect(res.clearCookie).toHaveBeenCalled();
    });

    it("rejects a session whose tokenVersion no longer matches the user", async () => {
        const record = buildRecord({ tokenVersion: 6 });
        RefreshToken.findOne.mockResolvedValue(record);
        User.findById.mockResolvedValue(buildUser({ tokenVersion: 7 }));

        const res = mockRes();
        await refreshSession(refreshRequest(), res);

        expect(res.status).toHaveBeenCalledWith(401);
        expect(record.save).toHaveBeenCalled();
        expect(res.clearCookie).toHaveBeenCalled();
    });

    it("refuses to rotate for a suspended user and revokes their sessions", async () => {
        RefreshToken.findOne.mockResolvedValue(buildRecord());
        User.findById.mockResolvedValue(buildUser({ isActive: false }));

        const res = mockRes();
        await refreshSession(refreshRequest(), res);

        expect(res.status).toHaveBeenCalledWith(401);
        expect(RefreshToken.updateMany).toHaveBeenCalled();
        expect(res.clearCookie).toHaveBeenCalled();
    });

    it("logout revokes the presented token and clears the cookie", async () => {
        const res = mockRes();
        await logout(refreshRequest("logout-token"), res);

        expect(RefreshToken.updateOne).toHaveBeenCalledWith(
            { tokenHash: hashRefreshToken("logout-token"), revokedAt: null },
            expect.any(Object)
        );
        expect(res.clearCookie).toHaveBeenCalledWith("refreshToken", expect.any(Object));
        expect(res.status).toHaveBeenCalledWith(200);
    });

    it("logout still succeeds without a cookie", async () => {
        const res = mockRes();
        await logout(refreshRequest(null), res);

        expect(RefreshToken.updateOne).not.toHaveBeenCalled();
        expect(res.status).toHaveBeenCalledWith(200);
    });
});
