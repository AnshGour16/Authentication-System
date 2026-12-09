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

const bcrypt = require("bcrypt");
const User = require("../../models/User");
const { register, login } = require("../../controllers/authController");
const { validatePassword } = require("../../utils/passwordPolicy");
const escapeHtml = require("../../utils/escapeHtml");
const { signToken, getJwtSecret } = require("../../utils/token");
const demoReadOnly = require("../../middleware/demoMiddleware");

const mockRes = () => {
    const res = {};
    res.status = jest.fn().mockReturnValue(res);
    res.json = jest.fn().mockReturnValue(res);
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
