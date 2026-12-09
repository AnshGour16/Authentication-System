/**
 * OpenAPI 3.0 description of the public SecureAuth API.
 *
 * The spec is served at /api/docs.json and rendered by the self-hosted
 * Swagger UI at /api-docs. Keeping the UI assets local preserves the strict
 * `script-src 'self'` Content Security Policy.
 */
const errorResponse = (description) => ({
    description,
    content: {
        "application/json": {
            schema: { $ref: "#/components/schemas/Error" }
        }
    }
});

const bearerSecurity = [{ bearerAuth: [] }];

const openapi = {
    openapi: "3.0.3",
    info: {
        title: "SecureAuth API",
        version: "1.1.0",
        description:
            "Authentication, session management, administration, and audit API. " +
            "Access tokens are short-lived JWTs sent as Bearer tokens. Refresh tokens " +
            "are opaque values stored in an httpOnly, SameSite=Strict cookie scoped to /api/auth."
    },
    servers: [{ url: "/", description: "Current deployment" }],
    tags: [
        { name: "System", description: "Health and documentation endpoints" },
        { name: "Auth", description: "Registration, sign-in, recovery, and verification" },
        { name: "Sessions", description: "Authenticated device and session management" },
        { name: "Admin", description: "Role administration, invitations, and audit trail" }
    ],
    components: {
        securitySchemes: {
            bearerAuth: {
                type: "http",
                scheme: "bearer",
                bearerFormat: "JWT"
            },
            refreshCookie: {
                type: "apiKey",
                in: "cookie",
                name: "refreshToken"
            }
        },
        schemas: {
            Error: {
                type: "object",
                properties: {
                    success: { type: "boolean", example: false },
                    message: { type: "string", example: "Invalid email or password" },
                    code: { type: "string", example: "EMAIL_NOT_VERIFIED" },
                    attemptsRemaining: { type: "integer", example: 3 }
                }
            },
            User: {
                type: "object",
                properties: {
                    id: { type: "string", example: "671ad89e7f3a9b1c2d3e4f5a" },
                    name: { type: "string", example: "Demo User" },
                    email: { type: "string", format: "email", example: "user@demo.com" },
                    role: { type: "string", enum: ["user", "admin"] },
                    isActive: { type: "boolean" },
                    isDemo: { type: "boolean" },
                    emailVerified: { type: "boolean" },
                    lastLogin: { type: "string", format: "date-time", nullable: true }
                }
            },
            AuthResponse: {
                type: "object",
                properties: {
                    success: { type: "boolean", example: true },
                    message: { type: "string" },
                    token: { type: "string", description: "Short-lived access JWT" },
                    user: { $ref: "#/components/schemas/User" }
                }
            },
            Session: {
                type: "object",
                properties: {
                    id: { type: "string" },
                    device: { type: "string", example: "Mozilla/5.0 ..." },
                    ip: { type: "string", example: "203.0.113.9" },
                    createdAt: { type: "string", format: "date-time" },
                    lastUsedAt: { type: "string", format: "date-time" },
                    expiresAt: { type: "string", format: "date-time" },
                    current: { type: "boolean" }
                }
            },
            AuditEvent: {
                type: "object",
                properties: {
                    id: { type: "string" },
                    event: { type: "string", example: "admin.user_role_updated" },
                    status: { type: "string", enum: ["success", "failure", "denied"] },
                    userName: { type: "string" },
                    userEmail: { type: "string", format: "email" },
                    role: { type: "string" },
                    targetEmail: { type: "string", format: "email", nullable: true },
                    timestamp: { type: "string", format: "date-time" },
                    ip: { type: "string", nullable: true },
                    device: { type: "string" },
                    metadata: { type: "object", nullable: true }
                }
            },
            Invitation: {
                type: "object",
                properties: {
                    id: { type: "string" },
                    email: { type: "string", format: "email" },
                    role: { type: "string", enum: ["user", "admin"] },
                    status: { type: "string", enum: ["pending", "accepted", "revoked", "expired"] },
                    invitedByEmail: { type: "string", format: "email", nullable: true },
                    expiresAt: { type: "string", format: "date-time" },
                    acceptedAt: { type: "string", format: "date-time", nullable: true },
                    createdAt: { type: "string", format: "date-time" }
                }
            }
        },
        responses: {
            Unauthorized: errorResponse("Missing, invalid, or revoked access token"),
            Forbidden: errorResponse("Insufficient role or read-only demo account"),
            RateLimited: errorResponse("Too many requests")
        }
    },
    paths: {
        "/api/health": {
            get: {
                tags: ["System"],
                summary: "Health check",
                description: "Reports whether the API and MongoDB connection are ready.",
                responses: {
                    200: {
                        description: "Service healthy",
                        content: {
                            "application/json": {
                                schema: {
                                    type: "object",
                                    properties: {
                                        success: { type: "boolean", example: true },
                                        message: { type: "string" }
                                    }
                                }
                            }
                        }
                    },
                    503: errorResponse("Database connecting or disconnected")
                }
            }
        },
        "/api/auth/register": {
            post: {
                tags: ["Auth"],
                summary: "Register a standard user",
                description:
                    "Public registration always creates role=user. When email verification is " +
                    "required, the account starts unverified and a verification link is sent.",
                requestBody: {
                    required: true,
                    content: {
                        "application/json": {
                            schema: {
                                type: "object",
                                required: ["name", "email", "password"],
                                properties: {
                                    name: { type: "string", maxLength: 100 },
                                    email: { type: "string", format: "email", maxLength: 255 },
                                    password: { type: "string", minLength: 8, maxLength: 128 }
                                }
                            }
                        }
                    }
                },
                responses: {
                    201: {
                        description: "Account created",
                        content: {
                            "application/json": {
                                schema: {
                                    type: "object",
                                    properties: {
                                        success: { type: "boolean", example: true },
                                        message: { type: "string" },
                                        userId: { type: "string" },
                                        role: { type: "string", example: "user" },
                                        emailVerified: { type: "boolean" },
                                        verificationRequired: { type: "boolean" }
                                    }
                                }
                            }
                        }
                    },
                    400: errorResponse("Validation failed"),
                    409: errorResponse("Email already registered"),
                    429: { $ref: "#/components/responses/RateLimited" }
                }
            }
        },
        "/api/auth/login": {
            post: {
                tags: ["Auth"],
                summary: "Sign in and start a refresh session",
                description:
                    "Returns a 15-minute access token and sets the refreshToken httpOnly cookie. " +
                    "Unverified accounts receive code=EMAIL_NOT_VERIFIED when verification is enforced.",
                requestBody: {
                    required: true,
                    content: {
                        "application/json": {
                            schema: {
                                type: "object",
                                required: ["email", "password"],
                                properties: {
                                    email: { type: "string", format: "email" },
                                    password: { type: "string" }
                                }
                            }
                        }
                    }
                },
                responses: {
                    200: {
                        description: "Signed in",
                        headers: {
                            "Set-Cookie": {
                                description: "refreshToken=<opaque>; HttpOnly; SameSite=Strict; Path=/api/auth",
                                schema: { type: "string" }
                            }
                        },
                        content: {
                            "application/json": {
                                schema: { $ref: "#/components/schemas/AuthResponse" }
                            }
                        }
                    },
                    400: errorResponse("Missing credentials"),
                    401: errorResponse("Invalid credentials"),
                    403: errorResponse("Account deactivated or email not verified"),
                    423: errorResponse("Account temporarily locked"),
                    429: { $ref: "#/components/responses/RateLimited" }
                }
            }
        },
        "/api/auth/refresh": {
            post: {
                tags: ["Auth"],
                summary: "Rotate the refresh cookie",
                security: [{ refreshCookie: [] }],
                responses: {
                    200: {
                        description: "New access token and rotated refresh cookie",
                        content: {
                            "application/json": {
                                schema: { $ref: "#/components/schemas/AuthResponse" }
                            }
                        }
                    },
                    401: errorResponse("Refresh session missing, expired, revoked, or reused"),
                    429: { $ref: "#/components/responses/RateLimited" }
                }
            }
        },
        "/api/auth/logout": {
            post: {
                tags: ["Auth"],
                summary: "Revoke the presented refresh session",
                security: [{ refreshCookie: [] }],
                responses: {
                    200: {
                        description: "Signed out",
                        content: {
                            "application/json": {
                                schema: {
                                    type: "object",
                                    properties: {
                                        success: { type: "boolean", example: true },
                                        message: { type: "string" }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        },
        "/api/auth/forgot-password": {
            post: {
                tags: ["Auth"],
                summary: "Request a password-reset OTP",
                description:
                    "Always returns a generic response to prevent account enumeration. " +
                    "The OTP is stored only as an HMAC digest and expires after 10 minutes.",
                requestBody: {
                    required: true,
                    content: {
                        "application/json": {
                            schema: {
                                type: "object",
                                required: ["email"],
                                properties: { email: { type: "string", format: "email" } }
                            }
                        }
                    }
                },
                responses: {
                    200: {
                        description: "Generic acknowledgement",
                        content: {
                            "application/json": {
                                schema: {
                                    type: "object",
                                    properties: {
                                        success: { type: "boolean", example: true },
                                        message: { type: "string" }
                                    }
                                }
                            }
                        }
                    },
                    429: { $ref: "#/components/responses/RateLimited" }
                }
            }
        },
        "/api/auth/verify-otp": {
            post: {
                tags: ["Auth"],
                summary: "Check a password-reset OTP without consuming it",
                requestBody: {
                    required: true,
                    content: {
                        "application/json": {
                            schema: {
                                type: "object",
                                required: ["email", "otp"],
                                properties: {
                                    email: { type: "string", format: "email" },
                                    otp: { type: "string", pattern: "^\\d{6}$" }
                                }
                            }
                        }
                    }
                },
                responses: {
                    200: { description: "OTP valid" },
                    400: errorResponse("Invalid, expired, or attempt-limited OTP"),
                    429: { $ref: "#/components/responses/RateLimited" }
                }
            }
        },
        "/api/auth/reset-password": {
            post: {
                tags: ["Auth"],
                summary: "Reset a password with an OTP",
                description:
                    "Consumes the OTP, bumps tokenVersion, and revokes every refresh session for the account.",
                requestBody: {
                    required: true,
                    content: {
                        "application/json": {
                            schema: {
                                type: "object",
                                required: ["email", "otp", "newPassword"],
                                properties: {
                                    email: { type: "string", format: "email" },
                                    otp: { type: "string", pattern: "^\\d{6}$" },
                                    newPassword: { type: "string", minLength: 8, maxLength: 128 }
                                }
                            }
                        }
                    }
                },
                responses: {
                    200: { description: "Password reset" },
                    400: errorResponse("Validation failed or OTP invalid"),
                    403: errorResponse("Demo account is read-only"),
                    429: { $ref: "#/components/responses/RateLimited" }
                }
            }
        },
        "/api/auth/verify-email": {
            post: {
                tags: ["Auth"],
                summary: "Consume an email-verification link",
                requestBody: {
                    required: true,
                    content: {
                        "application/json": {
                            schema: {
                                type: "object",
                                required: ["token"],
                                properties: { token: { type: "string" } }
                            }
                        }
                    }
                },
                responses: {
                    200: { description: "Email verified" },
                    400: errorResponse("Invalid or expired verification token"),
                    429: { $ref: "#/components/responses/RateLimited" }
                }
            }
        },
        "/api/auth/resend-verification": {
            post: {
                tags: ["Auth"],
                summary: "Request a new verification link",
                description: "Unknown and already-verified addresses receive the same generic response.",
                requestBody: {
                    required: true,
                    content: {
                        "application/json": {
                            schema: {
                                type: "object",
                                required: ["email"],
                                properties: { email: { type: "string", format: "email" } }
                            }
                        }
                    }
                },
                responses: {
                    200: { description: "Generic acknowledgement" },
                    400: errorResponse("Invalid email address"),
                    429: { $ref: "#/components/responses/RateLimited" }
                }
            }
        },
        "/api/auth/invitation": {
            get: {
                tags: ["Auth"],
                summary: "Inspect an invitation token",
                parameters: [
                    {
                        name: "token",
                        in: "query",
                        required: true,
                        schema: { type: "string" }
                    }
                ],
                responses: {
                    200: {
                        description: "Invitation details",
                        content: {
                            "application/json": {
                                schema: {
                                    type: "object",
                                    properties: {
                                        success: { type: "boolean", example: true },
                                        invitation: {
                                            type: "object",
                                            properties: {
                                                email: { type: "string", format: "email" },
                                                role: { type: "string", enum: ["user", "admin"] },
                                                invitedByEmail: { type: "string", format: "email" },
                                                expiresAt: { type: "string", format: "date-time" }
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    },
                    400: errorResponse("Missing token"),
                    404: errorResponse("Invalid, used, or revoked invitation"),
                    410: errorResponse("Invitation expired"),
                    429: { $ref: "#/components/responses/RateLimited" }
                }
            }
        },
        "/api/auth/accept-invite": {
            post: {
                tags: ["Auth"],
                summary: "Accept an invitation and create the account",
                description: "Creates the invited account, marks the invitation accepted, and signs the user in.",
                requestBody: {
                    required: true,
                    content: {
                        "application/json": {
                            schema: {
                                type: "object",
                                required: ["token", "name", "password"],
                                properties: {
                                    token: { type: "string" },
                                    name: { type: "string", maxLength: 100 },
                                    password: { type: "string", minLength: 8, maxLength: 128 }
                                }
                            }
                        }
                    }
                },
                responses: {
                    201: {
                        description: "Invitation accepted and session started",
                        content: {
                            "application/json": {
                                schema: { $ref: "#/components/schemas/AuthResponse" }
                            }
                        }
                    },
                    400: errorResponse("Validation failed or invitation invalid"),
                    409: errorResponse("Account exists or invitation already used"),
                    410: errorResponse("Invitation expired"),
                    429: { $ref: "#/components/responses/RateLimited" }
                }
            }
        },
        "/api/auth/profile": {
            get: {
                tags: ["Auth"],
                summary: "Get the current profile",
                security: bearerSecurity,
                responses: {
                    200: {
                        description: "Profile",
                        content: {
                            "application/json": {
                                schema: {
                                    type: "object",
                                    properties: {
                                        success: { type: "boolean", example: true },
                                        user: { $ref: "#/components/schemas/User" }
                                    }
                                }
                            }
                        }
                    },
                    401: { $ref: "#/components/responses/Unauthorized" }
                }
            },
            put: {
                tags: ["Auth"],
                summary: "Update the display name",
                security: bearerSecurity,
                requestBody: {
                    required: true,
                    content: {
                        "application/json": {
                            schema: {
                                type: "object",
                                required: ["name"],
                                properties: { name: { type: "string", maxLength: 100 } }
                            }
                        }
                    }
                },
                responses: {
                    200: { description: "Profile updated" },
                    400: errorResponse("Validation failed"),
                    401: { $ref: "#/components/responses/Unauthorized" },
                    403: { $ref: "#/components/responses/Forbidden" }
                }
            }
        },
        "/api/auth/change-password": {
            post: {
                tags: ["Auth"],
                summary: "Change the password and rotate all sessions",
                security: bearerSecurity,
                requestBody: {
                    required: true,
                    content: {
                        "application/json": {
                            schema: {
                                type: "object",
                                required: ["currentPassword", "newPassword"],
                                properties: {
                                    currentPassword: { type: "string" },
                                    newPassword: { type: "string", minLength: 8, maxLength: 128 }
                                }
                            }
                        }
                    }
                },
                responses: {
                    200: {
                        description: "Password changed; a fresh token pair is issued",
                        content: {
                            "application/json": {
                                schema: { $ref: "#/components/schemas/AuthResponse" }
                            }
                        }
                    },
                    400: errorResponse("Validation failed"),
                    401: errorResponse("Current password incorrect"),
                    403: { $ref: "#/components/responses/Forbidden" }
                }
            }
        },
        "/api/auth/sessions": {
            get: {
                tags: ["Sessions"],
                summary: "List active devices and recent login history",
                security: bearerSecurity,
                responses: {
                    200: {
                        description: "Active sessions",
                        content: {
                            "application/json": {
                                schema: {
                                    type: "object",
                                    properties: {
                                        success: { type: "boolean", example: true },
                                        currentSession: {
                                            type: "object",
                                            properties: {
                                                ip: { type: "string" },
                                                device: { type: "string" },
                                                activeSince: { type: "string", format: "date-time" },
                                                sessionId: { type: "string", nullable: true }
                                            }
                                        },
                                        sessions: {
                                            type: "array",
                                            items: { $ref: "#/components/schemas/Session" }
                                        },
                                        history: {
                                            type: "array",
                                            items: {
                                                type: "object",
                                                properties: {
                                                    timestamp: { type: "string", format: "date-time" },
                                                    ip: { type: "string" },
                                                    device: { type: "string" },
                                                    status: { type: "string", enum: ["success", "failed"] }
                                                }
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    },
                    401: { $ref: "#/components/responses/Unauthorized" }
                }
            }
        },
        "/api/auth/sessions/revoke-others": {
            post: {
                tags: ["Sessions"],
                summary: "Revoke every session except the current device",
                security: [...bearerSecurity, { refreshCookie: [] }],
                responses: {
                    200: {
                        description: "Other sessions revoked",
                        content: {
                            "application/json": {
                                schema: {
                                    type: "object",
                                    properties: {
                                        success: { type: "boolean", example: true },
                                        message: { type: "string" },
                                        revokedCount: { type: "integer" }
                                    }
                                }
                            }
                        }
                    },
                    401: { $ref: "#/components/responses/Unauthorized" },
                    403: { $ref: "#/components/responses/Forbidden" }
                }
            }
        },
        "/api/auth/sessions/{id}": {
            delete: {
                tags: ["Sessions"],
                summary: "Revoke one device session",
                security: bearerSecurity,
                parameters: [
                    {
                        name: "id",
                        in: "path",
                        required: true,
                        schema: { type: "string" }
                    }
                ],
                responses: {
                    200: { description: "Session revoked" },
                    400: errorResponse("Invalid session ID"),
                    401: { $ref: "#/components/responses/Unauthorized" },
                    403: { $ref: "#/components/responses/Forbidden" },
                    404: errorResponse("Session not found")
                }
            }
        },
        "/api/admin/stats": {
            get: {
                tags: ["Admin"],
                summary: "Get KPI counts",
                security: bearerSecurity,
                responses: {
                    200: {
                        description: "Statistics",
                        content: {
                            "application/json": {
                                schema: {
                                    type: "object",
                                    properties: {
                                        success: { type: "boolean", example: true },
                                        stats: {
                                            type: "object",
                                            properties: {
                                                totalUsers: { type: "integer" },
                                                activeUsers: { type: "integer" },
                                                inactiveUsers: { type: "integer" },
                                                adminCount: { type: "integer" },
                                                newUsers24h: { type: "integer" },
                                                lockedUsers: { type: "integer" },
                                                unverifiedUsers: { type: "integer" },
                                                pendingInvitations: { type: "integer" }
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    },
                    401: { $ref: "#/components/responses/Unauthorized" },
                    403: { $ref: "#/components/responses/Forbidden" }
                }
            }
        },
        "/api/admin/users": {
            get: {
                tags: ["Admin"],
                summary: "List or search users",
                security: bearerSecurity,
                parameters: [
                    { name: "search", in: "query", schema: { type: "string" } }
                ],
                responses: {
                    200: {
                        description: "User directory (demo admins see demo accounts only)",
                        content: {
                            "application/json": {
                                schema: {
                                    type: "object",
                                    properties: {
                                        success: { type: "boolean", example: true },
                                        count: { type: "integer" },
                                        users: {
                                            type: "array",
                                            items: { $ref: "#/components/schemas/User" }
                                        }
                                    }
                                }
                            }
                        }
                    },
                    401: { $ref: "#/components/responses/Unauthorized" },
                    403: { $ref: "#/components/responses/Forbidden" }
                }
            }
        },
        "/api/admin/users/{id}/role": {
            patch: {
                tags: ["Admin"],
                summary: "Promote or demote a user",
                security: bearerSecurity,
                parameters: [
                    { name: "id", in: "path", required: true, schema: { type: "string" } }
                ],
                requestBody: {
                    required: true,
                    content: {
                        "application/json": {
                            schema: {
                                type: "object",
                                required: ["role"],
                                properties: { role: { type: "string", enum: ["user", "admin"] } }
                            }
                        }
                    }
                },
                responses: {
                    200: { description: "Role updated" },
                    400: errorResponse("Invalid role or self-demotion"),
                    401: { $ref: "#/components/responses/Unauthorized" },
                    403: { $ref: "#/components/responses/Forbidden" },
                    404: errorResponse("User not found")
                }
            }
        },
        "/api/admin/users/{id}/status": {
            patch: {
                tags: ["Admin"],
                summary: "Activate or suspend a user",
                security: bearerSecurity,
                parameters: [
                    { name: "id", in: "path", required: true, schema: { type: "string" } }
                ],
                requestBody: {
                    required: true,
                    content: {
                        "application/json": {
                            schema: {
                                type: "object",
                                required: ["isActive"],
                                properties: { isActive: { type: "boolean" } }
                            }
                        }
                    }
                },
                responses: {
                    200: { description: "Status updated" },
                    400: errorResponse("Invalid status or self-suspension"),
                    401: { $ref: "#/components/responses/Unauthorized" },
                    403: { $ref: "#/components/responses/Forbidden" },
                    404: errorResponse("User not found")
                }
            }
        },
        "/api/admin/users/{id}": {
            delete: {
                tags: ["Admin"],
                summary: "Delete a user",
                security: bearerSecurity,
                parameters: [
                    { name: "id", in: "path", required: true, schema: { type: "string" } }
                ],
                responses: {
                    200: { description: "User deleted" },
                    400: errorResponse("Invalid ID or self-deletion"),
                    401: { $ref: "#/components/responses/Unauthorized" },
                    403: { $ref: "#/components/responses/Forbidden" },
                    404: errorResponse("User not found")
                }
            }
        },
        "/api/admin/audit-logs": {
            get: {
                tags: ["Admin"],
                summary: "Read the immutable audit trail",
                security: bearerSecurity,
                parameters: [
                    { name: "event", in: "query", schema: { type: "string" } },
                    {
                        name: "status",
                        in: "query",
                        schema: { type: "string", enum: ["success", "failure", "denied"] }
                    },
                    {
                        name: "limit",
                        in: "query",
                        schema: { type: "integer", minimum: 1, maximum: 200, default: 100 }
                    }
                ],
                responses: {
                    200: {
                        description: "Audit events, newest first",
                        content: {
                            "application/json": {
                                schema: {
                                    type: "object",
                                    properties: {
                                        success: { type: "boolean", example: true },
                                        count: { type: "integer" },
                                        total: { type: "integer" },
                                        events: {
                                            type: "array",
                                            items: { $ref: "#/components/schemas/AuditEvent" }
                                        }
                                    }
                                }
                            }
                        }
                    },
                    401: { $ref: "#/components/responses/Unauthorized" },
                    403: { $ref: "#/components/responses/Forbidden" }
                }
            }
        },
        "/api/admin/invitations": {
            get: {
                tags: ["Admin"],
                summary: "List invitations",
                security: bearerSecurity,
                parameters: [
                    {
                        name: "status",
                        in: "query",
                        schema: {
                            type: "string",
                            enum: ["pending", "accepted", "revoked", "expired"]
                        }
                    }
                ],
                responses: {
                    200: {
                        description: "Invitations",
                        content: {
                            "application/json": {
                                schema: {
                                    type: "object",
                                    properties: {
                                        success: { type: "boolean", example: true },
                                        count: { type: "integer" },
                                        invitations: {
                                            type: "array",
                                            items: { $ref: "#/components/schemas/Invitation" }
                                        }
                                    }
                                }
                            }
                        }
                    },
                    401: { $ref: "#/components/responses/Unauthorized" },
                    403: { $ref: "#/components/responses/Forbidden" }
                }
            },
            post: {
                tags: ["Admin"],
                summary: "Invite a new administrator",
                security: bearerSecurity,
                requestBody: {
                    required: true,
                    content: {
                        "application/json": {
                            schema: {
                                type: "object",
                                required: ["email"],
                                properties: {
                                    email: { type: "string", format: "email" },
                                    role: { type: "string", enum: ["user", "admin"], default: "admin" }
                                }
                            }
                        }
                    }
                },
                responses: {
                    201: {
                        description: "Invitation created and emailed",
                        content: {
                            "application/json": {
                                schema: {
                                    type: "object",
                                    properties: {
                                        success: { type: "boolean", example: true },
                                        message: { type: "string" },
                                        invitation: { $ref: "#/components/schemas/Invitation" }
                                    }
                                }
                            }
                        }
                    },
                    400: errorResponse("Invalid email or role"),
                    401: { $ref: "#/components/responses/Unauthorized" },
                    403: { $ref: "#/components/responses/Forbidden" },
                    409: errorResponse("Account or pending invitation already exists"),
                    429: { $ref: "#/components/responses/RateLimited" },
                    502: errorResponse("Email delivery failed")
                }
            }
        },
        "/api/admin/invitations/{id}": {
            delete: {
                tags: ["Admin"],
                summary: "Revoke a pending invitation",
                security: bearerSecurity,
                parameters: [
                    { name: "id", in: "path", required: true, schema: { type: "string" } }
                ],
                responses: {
                    200: { description: "Invitation revoked" },
                    400: errorResponse("Invalid invitation ID"),
                    401: { $ref: "#/components/responses/Unauthorized" },
                    403: { $ref: "#/components/responses/Forbidden" },
                    404: errorResponse("Pending invitation not found")
                }
            }
        }
    }
};

module.exports = openapi;
