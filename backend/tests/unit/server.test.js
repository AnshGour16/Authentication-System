const request = require("supertest");
const app = require("../../server");

describe("Server hardening", () => {
    it("returns JSON 404 for unknown API routes", async () => {
        const res = await request(app).get("/api/does-not-exist");

        expect(res.statusCode).toBe(404);
        expect(res.type).toMatch(/json/);
        expect(res.body).toEqual({
            success: false,
            message: "API endpoint not found"
        });
    });

    it("sends security headers on static pages", async () => {
        const res = await request(app).get("/login");

        expect(res.statusCode).toBe(200);
        expect(res.headers["x-content-type-options"]).toBe("nosniff");
        expect(res.headers["x-frame-options"]).toBe("DENY");
        expect(res.headers["referrer-policy"]).toBe("no-referrer");
        expect(res.headers["content-security-policy"]).toContain("script-src 'self'");
        expect(res.headers["content-security-policy"]).toContain("frame-ancestors 'none'");

        const csp = res.headers["content-security-policy"];
        const scriptSrc = csp
            .split(";")
            .map((directive) => directive.trim())
            .find((directive) => directive.startsWith("script-src "));
        expect(scriptSrc).toBe("script-src 'self'");
    });

    it("does not disclose the database connection string in health responses", async () => {
        const res = await request(app).get("/api/health");

        expect([200, 503]).toContain(res.statusCode);
        const body = JSON.stringify(res.body);
        expect(body).not.toMatch(/mongodb\+srv/i);
        expect(body).not.toMatch(/password/i);
        expect(body).not.toMatch(/cluster0/i);
    });
});
