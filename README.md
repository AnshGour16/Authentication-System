# SecureAuth — Full-Stack Authentication & RBAC Platform

A full-stack authentication and identity management project built with **Node.js, Express, MongoDB Atlas (Mongoose), JWT, bcrypt, and Nodemailer**. It includes a multi-page vanilla JavaScript frontend, role-based access control, an administrator console, OTP-based password recovery, and an interactive API console.

[![CI](https://github.com/AnshGour16/Authentication-System/actions/workflows/ci.yml/badge.svg)](https://github.com/AnshGour16/Authentication-System/actions/workflows/ci.yml)

The live deployment is a **portfolio demo**. Demo accounts are intentionally public and read-only; do not treat the demo database as a place for real personal data.

---

## Live demo

- **Landing page:** https://authentication-system-gules.vercel.app/
- **API console:** https://authentication-system-gules.vercel.app/docs
- **Demo admin:** `admin@demo.com` / `AdminPass123!` (read-only)
- **Demo user:** `user@demo.com` / `UserPass123!` (read-only)

Demo accounts cannot change passwords, edit profiles, or perform admin mutations. Register your own account to exercise the write flows.

---

## Features

### Authentication
- Registration with server-side password policy (8+ characters, upper, lower, number, symbol).
- bcrypt hashing with cost factor 12.
- JWT access tokens (15m) with a `tokenVersion` claim.
- Rotating refresh sessions: opaque 7-day tokens hashed at rest, delivered in an httpOnly `SameSite=Strict` cookie scoped to `/api/auth`.
- Reuse detection with a short grace window for concurrent tabs; password resets, password changes, role changes, and suspensions revoke refresh sessions.
- The access token is held in memory only; the refresh cookie restores the session after navigation.
- Account lockout after 5 consecutive failed logins (15 minutes).
- Login history with IP address, device, timestamp, and success/failure status.
- OTP-based password recovery with a 10-minute expiry, single-use codes, and a 5-attempt limit.
- Generic password-recovery responses to prevent account enumeration.
- Server-side rejection of HTML delimiters in names and email addresses.

### Authorization
- Public registration always creates a `user`; the API ignores any `role` supplied by the client.
- Admins are provisioned through the seed script or a trusted back-office flow.
- Every protected request re-loads the user from MongoDB. Role, active status, and `tokenVersion` are read from the database, not trusted from the JWT.
- Demotions, suspensions, deletions, password changes, and password resets invalidate existing tokens immediately.
- Read-only demo accounts are enforced by middleware.

### Frontend pages
- `/` — landing page and live feature overview.
- `/login` — sign-in with demo credential autofill and lockout feedback.
- `/register` — account creation with a live password-strength meter. No role selector: all public sign-ups are standard users.
- `/forgot-password` — three-step OTP reset wizard.
- `/dashboard` — profile settings, password change, JWT inspector, protected-endpoint tester, and login/session history.
- `/admin` — KPI cards, searchable user directory, role/status controls, deletion, and audit log.
- `/docs` — interactive API console that can execute requests against the live backend.

### Security headers and API behavior
- Helmet with a strict Content-Security-Policy (`script-src 'self'`, no inline scripts), frame denial, referrer policy, and MIME sniffing protection.
- Security headers for static pages via `vercel.json` (including HSTS on Vercel).
- CORS allowlist via `CORS_ORIGINS`; same-origin by default.
- JSON 404 responses for unknown `/api/*` routes.
- 20 KB JSON/urlencoded payload cap.
- Input type checks that reject NoSQL operator injection.
- Escaped output for every value rendered into HTML.
- Health endpoint that never exposes the database host or connection string.

---

## Tech stack

| Layer | Technology |
| :--- | :--- |
| Backend | Node.js, Express 5 |
| Database | MongoDB Atlas or local MongoDB via Mongoose |
| Auth & RBAC | `jsonwebtoken`, `bcrypt`, custom middleware |
| Email | Nodemailer (SMTP) |
| Frontend | HTML5, CSS, vanilla JavaScript, Bootstrap Icons |
| Tests | Jest, Supertest |
| Deployment | Vercel serverless (`api/index.js`, `vercel.json`) |

---

## Project structure

```text
Authentication-Project/
├── .github/workflows/ci.yml      # Unit + integration tests against MongoDB 7
├── api/
│   └── index.js                  # Vercel serverless entry point
├── backend/
│   ├── config/db.js              # MongoDB connection
│   ├── controllers/
│   │   ├── authController.js     # Register, login, refresh, logout, OTP, profile
│   │   └── adminController.js    # Stats, user management, audit logs
│   ├── middleware/
│   │   ├── authMiddleware.js     # JWT + database-backed authorization
│   │   ├── roleMiddleware.js     # RBAC role checks
│   │   ├── demoMiddleware.js     # Read-only demo guard
│   │   └── rateLimiter.js        # Per-instance rate limiting
│   ├── models/
│   │   ├── User.js               # User schema and serialization rules
│   │   └── RefreshToken.js       # Hashed refresh sessions with TTL index
│   ├── routes/
│   │   ├── authRoutes.js
│   │   └── adminRoutes.js
│   ├── scripts/
│   │   └── purge-non-demo.js     # Guarded cleanup of non-demo accounts
│   ├── tests/
│   │   ├── unit/
│   │   └── integration/          # Gated; requires a disposable database
│   ├── utils/
│   │   ├── escapeHtml.js
│   │   ├── passwordPolicy.js
│   │   ├── refreshToken.js       # Cookie options and rotation helpers
│   │   ├── sendEmail.js
│   │   └── token.js
│   ├── seed.js                   # Demo account provisioning
│   ├── server.js                 # Express app and static routing
│   └── .env.example
├── public/                       # Single source of truth for the frontend
│   ├── index.html
│   ├── login.html
│   ├── register.html
│   ├── forgot-password.html
│   ├── dashboard.html
│   ├── admin.html
│   ├── docs.html
│   ├── robots.txt
│   ├── sitemap.xml
│   ├── style.css
│   └── js/
├── package.json
├── vercel.json
└── README.md
```

---

## Setup

### 1. Prerequisites
- Node.js 18+
- MongoDB Atlas account or a local MongoDB server

### 2. Install

```bash
git clone https://github.com/AnshGour16/Authentication-System.git
cd Authentication-System
npm install
cd backend
npm install
```

### 3. Configure environment

Copy `backend/.env.example` to `backend/.env` and fill in at least:

```env
NODE_ENV=development
MONGO_URI=mongodb+srv://<username>:<password>@<cluster>/authentication_db
JWT_SECRET=<long-random-secret>
EMAIL_USER=<smtp-user>
EMAIL_PASS=<smtp-app-password>
```

Generate a JWT secret with:

```bash
node -e "console.log(require('crypto').randomBytes(64).toString('hex'))"
```

Optional settings:

| Variable | Purpose |
| :--- | :--- |
| `CORS_ORIGINS` | Comma-separated extra allowed origins; same-origin by default |
| `DEMO_READ_ONLY` | `true` (default) blocks mutations for demo accounts |
| `JWT_EXPIRES_IN` | Access-token lifetime, default `15m` |
| `REFRESH_TOKEN_DAYS` | Refresh-session lifetime in days, default `7` (max `30`) |
| `SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD` | Override demo admin credentials |
| `SEED_USER_EMAIL` / `SEED_USER_PASSWORD` | Override demo user credentials |

### 4. Seed demo accounts

```bash
npm run seed
```

The seed script creates or updates:

- the two read-only demo login accounts, and
- eight fake directory users (`@example.com`) with synthetic login history, one suspended account, and one locked account, so the admin table and audit log are populated.

Every seeded account is flagged `isDemo`, so the public demo admin sees only demo data. The script never deletes other users and never creates a real administrator. Run it against a development or demo database, not a production dataset containing real personal data.

### 5. Clean a demo database

A deployment that was used before demo isolation can still contain non-demo accounts. Remove them before sharing the link:

```bash
cd backend
npm run purge:non-demo
```

That is a dry run: it prints totals and masked sample emails and changes nothing. When the output is correct, apply it:

```bash
# macOS / Linux
PURGE_CONFIRM=DELETE_NON_DEMO_USERS npm run purge:non-demo -- --apply

# PowerShell
$env:PURGE_CONFIRM='DELETE_NON_DEMO_USERS'; npm run purge:non-demo -- --apply
```

The script refuses to touch accounts flagged `isDemo: true`, requires both `--apply` and the confirmation value, and never runs without `MONGO_URI`. **Back up the database first.** Afterwards, run `npm run seed` to restore the synthetic directory.

### 6. Run

```bash
npm run dev
```

Pages:

- `http://localhost:5000/`
- `http://localhost:5000/login`
- `http://localhost:5000/register`
- `http://localhost:5000/forgot-password`
- `http://localhost:5000/dashboard`
- `http://localhost:5000/admin`
- `http://localhost:5000/docs`

---

## Tests

Run the unit suite (no database required):

```bash
cd backend
npx jest tests/unit
```

Integration tests are skipped by default and refuse to run unless both variables point at a **disposable** database:

```bash
RUN_INTEGRATION_TESTS=true MONGO_URI_TEST=mongodb://127.0.0.1:27017/secureauth_test npx jest tests/integration
```

The integration suite never reads `MONGO_URI`, so it cannot accidentally touch the production Atlas cluster.

CI runs both suites on every pull request and on `main` via `.github/workflows/ci.yml`, with a disposable MongoDB 7 service container. That means the HTTP-level flows (registration, login, OTP reset, token revocation, demo isolation) are exercised against a real database, not just mocks.

Coverage focuses on:

- registration ignoring client-supplied roles
- password policy enforcement
- bcrypt cost
- JWT `tokenVersion` and database-backed roles
- demoted/suspended users losing access
- demo read-only enforcement
- refresh-cookie rotation, replayed-token rejection, logout revocation
- HTML escaping
- JSON 404s and security headers

---

## API reference

### Public (`/api/auth`)

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `POST` | `/register` | Create a standard user account |
| `POST` | `/login` | Authenticate; returns an access token and sets the refresh cookie |
| `POST` | `/refresh` | Rotate the refresh cookie and mint a new access token |
| `POST` | `/logout` | Revoke the refresh session and clear the cookie |
| `POST` | `/forgot-password` | Request a 6-digit OTP (generic response) |
| `POST` | `/verify-otp` | Verify an OTP |
| `POST` | `/reset-password` | Reset the password with a valid OTP |

### Authenticated (`/api/auth`, Bearer token)

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/profile` | Current profile metadata |
| `PUT` | `/profile` | Update display name |
| `POST` | `/change-password` | Change password and receive a fresh token |
| `GET` | `/sessions` | Current session and recent login history |

Both `/login` and `/refresh` set the `refreshToken` cookie. The dashboard keeps the returned access token in memory and silently refreshes it on a 401.

### Admin (`/api/admin`, role `admin`)

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/stats` | KPI counts |
| `GET` | `/users` | User directory (`?search=`) |
| `PATCH` | `/users/:id/role` | Promote/demote a user |
| `PATCH` | `/users/:id/status` | Activate/suspend a user |
| `DELETE` | `/users/:id` | Delete a user |
| `GET` | `/audit-logs` | Recent authentication audit events |

Demo accounts receive `403 demoReadOnly` on role, status, delete, profile-update, and change-password routes.

---

## Security decisions and trade-offs

- **Access tokens in memory, refresh tokens in httpOnly cookies.** The 15-minute access token is never persisted, so XSS cannot read a long-lived credential from `localStorage`. The 7-day refresh token is an opaque random value stored only as a SHA-256 hash and scoped to `/api/auth` with `HttpOnly`, `SameSite=Strict`, and `Secure` in production. Rotation plus reuse detection limits the value of a stolen cookie. The remaining trade-off is CSRF protection relies on `SameSite=Strict` plus same-origin CORS; a dedicated CSRF token would be the next step if the cookie scope ever widens.
- **Database-backed authorization.** Each protected request performs an indexed `findById`. This is slightly more expensive than trusting the token, but it makes demotions and suspensions effective immediately.
- **bcrypt cost 12.** Chosen to balance resistance to offline cracking with serverless CPU limits.
- **In-memory rate limiting.** Works for a single instance but not across multiple Vercel lambdas. Distributed limiting with Upstash Redis is planned.
- **OTP storage.** Codes are generated with `crypto.randomInt` and stored in the user document with an expiry timestamp. A hashed code in a dedicated collection with a TTL index is planned.
- **Demo isolation.** Demo accounts are flagged in the database and blocked by middleware. The demo database should still contain only fake data.

---

## Known limitations

- The interactive `/docs` page is a hand-written console, not a generated OpenAPI/Swagger specification.
- Admin provisioning is a seed script, not an invitation workflow.
- Audit events are derived from login history; there is no separate immutable audit collection.
- No email-verification step on registration.
- Refresh-session management is per-token revocation, not a user-facing device list.
- Rate limiting is per instance, not distributed.
- OTPs are stored in plaintext in the user document (short-lived, single-use).

These are tracked for v1.1 rather than hidden.

---

## License

ISC.
