const jwt = require("jsonwebtoken");

jest.mock("../../models/User", () => ({
    findById: jest.fn()
}));

const User = require("../../models/User");
const authMiddleware = require("../../middleware/authMiddleware");

describe("Unit Test: Auth Middleware", () => {
    const originalSecret = process.env.JWT_SECRET;
    const testSecret = "unit_test_jwt_secret_key";
    const userId = "671ad89e7f3a9b1c2d3e4f5a";

    beforeAll(() => {
        process.env.JWT_SECRET = testSecret;
    });

    afterAll(() => {
        process.env.JWT_SECRET = originalSecret;
    });

    afterEach(() => {
        jest.clearAllMocks();
    });

    const createMockReqRes = (authHeader) => {
        const req = {
            headers: {}
        };
        if (authHeader !== undefined) {
            req.headers.authorization = authHeader;
        }

        const res = {
            statusCode: 200,
            body: null,
            status(code) {
                this.statusCode = code;
                return this;
            },
            json(data) {
                this.body = data;
                return this;
            }
        };

        const next = jest.fn();

        return { req, res, next };
    };

    const mockUserLookup = (user) => {
        User.findById.mockReturnValue({
            select: jest.fn().mockResolvedValue(user)
        });
    };

    const sign = (payload, options = { expiresIn: "1h" }) =>
        jwt.sign(payload, testSecret, options);

    it("returns 401 if the Authorization header is missing", async () => {
        const { req, res, next } = createMockReqRes(undefined);

        await authMiddleware(req, res, next);

        expect(res.statusCode).toBe(401);
        expect(res.body.success).toBe(false);
        expect(res.body.message).toBe("Authorization token required");
        expect(next).not.toHaveBeenCalled();
    });

    it("returns 401 if the Authorization format is invalid", async () => {
        const { req, res, next } = createMockReqRes("Bearer ");

        await authMiddleware(req, res, next);

        expect(res.statusCode).toBe(401);
        expect(res.body.message).toBe("Invalid authorization format");
        expect(next).not.toHaveBeenCalled();
    });

    it("returns 401 if the token is tampered or invalid", async () => {
        const { req, res, next } = createMockReqRes("Bearer invalid_signature_token_xyz");

        await authMiddleware(req, res, next);

        expect(res.statusCode).toBe(401);
        expect(res.body.message).toBe("Invalid or expired token");
        expect(next).not.toHaveBeenCalled();
    });

    it("returns 401 if the token is expired", async () => {
        const expiredToken = sign(
            { id: userId, email: "user@test.com", tokenVersion: 0 },
            { expiresIn: "0s" }
        );

        const { req, res, next } = createMockReqRes(`Bearer ${expiredToken}`);

        await authMiddleware(req, res, next);

        expect(res.statusCode).toBe(401);
        expect(res.body.message).toBe("Invalid or expired token");
        expect(next).not.toHaveBeenCalled();
    });

    it("uses the current database role, not the role embedded in the token", async () => {
        mockUserLookup({
            _id: userId,
            name: "Test User",
            email: "test@user.com",
            role: "user",
            isActive: true,
            isDemo: false,
            tokenVersion: 0
        });

        // Token still claims admin; DB says user. The middleware must not
        // leak the stale admin claim.
        const token = sign({
            id: userId,
            name: "Test User",
            email: "test@user.com",
            role: "admin",
            tokenVersion: 0
        });

        const { req, res, next } = createMockReqRes(`Bearer ${token}`);

        await authMiddleware(req, res, next);

        expect(next).toHaveBeenCalledTimes(1);
        expect(req.user.role).toBe("user");
        expect(req.user.id).toBe(userId);
        expect(User.findById).toHaveBeenCalledWith(userId);
    });

    it("returns 401 when the tokenVersion no longer matches", async () => {
        mockUserLookup({
            _id: userId,
            name: "Test User",
            email: "test@user.com",
            role: "admin",
            isActive: true,
            isDemo: false,
            tokenVersion: 2
        });

        const token = sign({ id: userId, role: "admin", tokenVersion: 1 });
        const { req, res, next } = createMockReqRes(`Bearer ${token}`);

        await authMiddleware(req, res, next);

        expect(res.statusCode).toBe(401);
        expect(res.body.message).toBe("Session has been revoked. Please sign in again.");
        expect(next).not.toHaveBeenCalled();
    });

    it("returns 403 when the account is deactivated", async () => {
        mockUserLookup({
            _id: userId,
            name: "Suspended User",
            email: "suspended@user.com",
            role: "user",
            isActive: false,
            isDemo: false,
            tokenVersion: 0
        });

        const token = sign({ id: userId, tokenVersion: 0 });
        const { req, res, next } = createMockReqRes(`Bearer ${token}`);

        await authMiddleware(req, res, next);

        expect(res.statusCode).toBe(403);
        expect(next).not.toHaveBeenCalled();
    });

    it("returns 401 when the user no longer exists", async () => {
        mockUserLookup(null);

        const token = sign({ id: userId, tokenVersion: 0 });
        const { req, res, next } = createMockReqRes(`Bearer ${token}`);

        await authMiddleware(req, res, next);

        expect(res.statusCode).toBe(401);
        expect(res.body.message).toBe("Session is no longer valid. Please sign in again.");
        expect(next).not.toHaveBeenCalled();
    });
});
