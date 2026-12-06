# AI-Powered University Helpdesk — Server (NUBT)

Express + MongoDB backend for the AI-Powered University Helpdesk. It provides the
REST API (health, profile, FAQs, tickets, conversations/messages, feedback) and
mounts **Better Auth** for email/password authentication, sharing the same
database and secret as the Next.js client so one session cookie works for both.

- **Runtime:** Node.js 22, ES modules (`"type": "module"`)
- **Framework:** Express 5
- **Database:** MongoDB (driver, no ODM)
- **Auth:** Better Auth 1.7 (`better-auth/node`)
- **Validation:** Zod 4
- **Tests:** Vitest 5 + Supertest 7

---

## Features

- Better Auth mounted at `/api/auth` (sign-up / sign-in / sign-out / get-session)
  — sessions verified server-side with `auth.api.getSession({ headers })`;
  cookies are **never** read or decoded manually.
- Server-side roles (`student` / `staff` / `admin`) stored in `studentProfiles`;
  clients cannot send a role (no self-promotion path anywhere in the API).
- Full CRUD for FAQs (public read, staff/admin manage), tickets (create, list,
  read, edit, status transitions, assignment), conversations + messages, and
  feedback — with ownership enforced server-side.
- Zod validation on every body, query and param (ObjectIds, enums, lengths,
  numeric bounds); uniform response envelope; centralized error handler mapping
  to 400/401/403/404/409/413/422/500 without leaking stack traces in production.
- Security: CORS restricted to `CLIENT_URL` (credentials allowed, no wildcard),
  100 kB JSON body limit, escaped user input in regex queries, `x-powered-by`
  disabled, fail-fast env validation (names only, never values).
- Idempotent collection setup at boot: `$jsonSchema` validators + indexes for
  the six app collections (Better Auth collections are never touched).

---

## Project structure

```
university-helpdesk-server/
├── index.js                     # Bootstrap: env check → connect → collections → listen
├── vitest.config.js             # Test runner config (setup file, sequential files)
├── .env.example                 # Documented environment template (placeholders)
├── scripts/
│   └── smoke.mjs                # Authenticated end-to-end smoke test (self-cleaning)
├── src/
│   ├── app.js                   # createApp(): CORS → /api/auth → json → routes → errors
│   ├── config/
│   │   ├── env.js               # Central env accessors, fail-fast on missing vars
│   │   ├── db.js                # Shared lazy MongoClient + pingDb()
│   │   └── auth.js              # Better Auth instance, getSessionFromRequest, cookie forwarding
│   ├── middleware/
│   │   ├── auth.js              # requireAuth / optionalAuth (populate req.user, req.profile)
│   │   ├── validate.js          # Zod middleware (body | query | params)
│   │   ├── apiError.js          # ApiError class + helpers
│   │   └── error.js             # notFound + centralized error handler
│   ├── services/
│   │   └── profileService.js    # ensureProfile (role bootstrap), requireRole
│   ├── setup/
│   │   └── collections.js       # ensureCollections(): validators + indexes
│   ├── validators/              # Zod schemas (enums mirror the client's meta.ts)
│   ├── controllers/             # health, profile, faq, ticket, conversation, feedback
│   ├── routes/index.js          # All endpoints + auth/validation wiring
│   └── utils/response.js        # ok()/fail() response envelope
└── tests/
    ├── setup.js                 # Sets test DB name BEFORE app modules load
    ├── helpers.js               # App bootstrap, sign-up/sign-in cookie helpers
    └── api.test.js              # 67 integration tests
```

---

## Getting started

### Prerequisites

- Node.js 22+ and npm
- MongoDB running locally (or a reachable MongoDB URI)

### Installation

```bash
npm install
cp .env.example .env      # then edit the values
```

### Environment variables

| Variable | Required | Purpose |
|---|---|---|
| `PORT` | no (default `5000`) | HTTP port |
| `NODE_ENV` | no (default `development`) | `production` enables stricter behavior (generic 500 messages, Better Auth rate limiting) |
| `DB_URI` | **yes** | MongoDB connection string (same instance as the client) |
| `DB_NAME` | no (default `university-helpdesk`) | Database name |
| `BETTER_AUTH_URL` | **yes** | Better Auth base URL — **must match the client exactly** |
| `BETTER_AUTH_SECRET` | **yes** | Better Auth secret — **must match the client exactly** |
| `CLIENT_URL` | yes (for browser use) | Comma-separated allowed CORS origins, e.g. `http://localhost:3000` |
| `ADMIN_EMAILS` | no | Comma-separated emails bootstrapped as `admin` on first profile creation |

`.env` is gitignored; `.env.example` contains placeholders only. Missing
required variables abort startup with the variable **name** only (values are
never printed).

### Running

```bash
npm run dev     # node --watch index.js (auto-restart)
npm start       # node index.js
```

On boot the server validates env, connects to MongoDB, creates/updates the six
app collections (validators + indexes, idempotent), and listens on `PORT`.

---

## How authentication works

1. The **Next.js client** mounts Better Auth at its own `/api/auth/*`
   (`src/app/api/auth/[...all]/route.ts`) using the same `DB_URI`, `DB_NAME`,
   `BETTER_AUTH_SECRET` and `BETTER_AUTH_URL`.
2. This server mounts Better Auth again at `/api/auth/*` via
   `toNodeHandler(auth.handler)` (placed **before** `express.json` because the
   handler reads the raw stream). Same secret + same database ⇒ the same
   `better-auth.session_token` cookie (HttpOnly, `Path=/`, SameSite=Lax) is
   valid on both servers. Cookies ignore ports, so a session established on
   `localhost:3000` is automatically sent to `localhost:5000`.
3. Protected routes run `requireAuth`, which calls
   `auth.api.getSession({ headers, returnHeaders: true })`. The cookie name and
   format are Better Auth internals — this server only forwards raw request
   headers and never decodes the token itself. Any `Set-Cookie` Better Auth
   produces (session refresh) is forwarded back with `res.append("Set-Cookie", …)`.
4. On the first authenticated request, `ensureProfile()` creates the user's
   `studentProfiles` document with the **server-determined** default role.

### Roles

| Role | How it is granted |
|---|---|
| `student` | Default for every new profile |
| `admin` | Email listed in `ADMIN_EMAILS` at first profile creation |
| `staff` | Set directly in the database (see below) — there is deliberately no API that grants it |

```js
// Grant staff (run once against the app database):
db.studentProfiles.updateOne({ email: "someone@nubt.edu" }, { $set: { role: "staff" } })
```

Authorization rules:

- Clients can never send `role`/`email` — the update schemas do not contain
  them and the controller strips them defensively (no self-promotion).
- Students only ever read **their own** tickets, conversations and feedback.
  Accessing another student's resource returns **404** (not 403) so ids cannot
  be probed.
- Staff/admin may read all tickets and read (not modify) student conversations;
  FAQ management, status changes and assignment require `staff`/`admin`.

### Calling the API from the browser

```ts
const res = await fetch("http://localhost:5000/api/tickets/my", {
  credentials: "include",   // send the session cookie
});
```

CORS allows only the origins in `CLIENT_URL` (with credentials), so the
Next.js app at `http://localhost:3000` is accepted and unknown origins get no
CORS headers.

---

## API reference

### Response envelope

```jsonc
// success
{ "success": true, "data": { } }

// error
{ "success": false, "error": { "message": "…", "details": [ { "path": "…", "message": "…" } ] } }
```

`details` is present on validation failures (422).

### Status codes

| Code | Meaning |
|---|---|
| 200 / 201 | OK / created |
| 400 | Malformed JSON or bad identifier format |
| 401 | Missing/invalid session |
| 403 | Authenticated but not allowed (role) |
| 404 | Not found — or hidden from you (students probing others' data) |
| 409 | Conflict (e.g. editing a closed ticket, duplicate key) |
| 413 | Request body over 100 kB |
| 422 | Zod validation failed (`details` lists the fields) |
| 500 | Unexpected server error (generic message in production) |

### Endpoints

`*` = requires session. Roles: **S**=student, **ST**=staff, **A**=admin.

#### Auth — Better Auth (`/api/auth/*`)

| Method | Path | Who | Notes |
|---|---|---|---|
| POST | `/api/auth/sign-up/email` | public | `{ email, password, name }` → sets session cookie |
| POST | `/api/auth/sign-in/email` | public | `{ email, password }` → sets session cookie |
| POST | `/api/auth/sign-out` | session | Invalidates the session |
| GET | `/api/auth/get-session` | session | Returns `{ session, user }` or null |

Send `Origin: <CLIENT_URL>` on auth POSTs (Better Auth's origin/CSRF check).

#### Health

| Method | Path | Who | Notes |
|---|---|---|---|
| GET | `/api/health` | public | `{ status, database, environment, timestamp, uptimeSeconds }` |

#### Profile

| Method | Path | Who | Notes |
|---|---|---|---|
| GET | `/api/profile` | * | Returns profile (auto-created on first call) |
| PUT | `/api/profile` | * | Partial: `name`, `department`, `semester`, `studentId`, `phone`, `bio`. `role`/`email` are rejected/ignored |

#### FAQs

| Method | Path | Who | Notes |
|---|---|---|---|
| GET | `/api/faqs` | public | Query: `category`, `search`, `page`, `limit`; staff may add `published=true\|false` |
| GET | `/api/faqs/:id` | public | Published only for non-staff; increments `views` |
| POST | `/api/faqs` | ST, A | `{ question, answer, category, published? }` → 201 |
| PUT | `/api/faqs/:id` | ST, A | Partial update |
| DELETE | `/api/faqs/:id` | ST, A | |

#### Tickets

| Method | Path | Who | Notes |
|---|---|---|---|
| POST | `/api/tickets` | * | `{ subject, description, category, priority? }` → 201, `status:"open"`, `ticketNumber: TK-YYMMDD-XXXXXX` |
| GET | `/api/tickets/my` | * | Own tickets. Query: `status`, `category`, `priority`, `search`, `page`, `limit` |
| GET | `/api/tickets` | ST, A | All tickets + `assignedTo`, `unassigned=true` filters |
| GET | `/api/tickets/:id` | owner, ST, A | Includes resolved `assignee` |
| PUT | `/api/tickets/:id` | owner, ST, A | Content only (`subject`, `description`, `category`, `priority`); **409** if closed |
| PATCH | `/api/tickets/:id/status` | ST, A | `{ status: open\|in_progress\|resolved\|closed }` |
| PATCH | `/api/tickets/:id/assign` | ST, A | `{ assignedTo: <staff/admin userId> \| null }`; **422** if the target is not staff/admin |

#### Conversations & messages

| Method | Path | Who | Notes |
|---|---|---|---|
| GET | `/api/conversations` | * | Own conversations, newest activity first, with preview |
| POST | `/api/conversations` | * | `{ title?, category? }` → 201 (defaults applied) |
| GET | `/api/conversations/:id` | owner, ST, A | Read-only for staff |
| PUT | `/api/conversations/:id` | owner | `{ title?, category? }` |
| DELETE | `/api/conversations/:id` | owner | Cascades to messages |
| GET | `/api/conversations/:id/messages` | owner, ST, A | Chronological; `page`, `limit` |
| POST | `/api/conversations/:id/messages` | owner | `{ content }` → 201; `role` is **forced to `"user"`** server-side |

#### Feedback

| Method | Path | Who | Notes |
|---|---|---|---|
| POST | `/api/feedback` | * | `{ rating: 1–5, comment?, ticketId? }`; a referenced ticket must be the caller's (**404** otherwise) |
| GET | `/api/feedback/my` | * | Own feedback only |

### Examples

```bash
# Sign up / sign in (capture the Set-Cookie header)
curl -i -X POST http://localhost:5000/api/auth/sign-up/email \
  -H "Content-Type: application/json" -H "Origin: http://localhost:3000" \
  -d '{"email":"student@nubt.edu","password":"Password123!","name":"Test Student"}'

# Use the cookie value from Set-Cookie:
curl http://localhost:5000/api/profile -H "Cookie: better-auth.session_token=<value>"

# Create a ticket
curl -X POST http://localhost:5000/api/tickets \
  -H "Content-Type: application/json" -H "Cookie: better-auth.session_token=<value>" \
  -d '{"subject":"Portal shows 500 error","description":"Since this morning the portal fails.","category":"IT Support","priority":"high"}'
```

---

## Database

Database `university-helpdesk` (see `DB_NAME`). Collections are created at boot
with `$jsonSchema` validators (`validationLevel: moderate`) and indexes.

### App collections

| Collection | Fields | Indexes |
|---|---|---|
| `studentProfiles` | `userId` (unique), `name`, `email`, `role` (student\|staff\|admin), `department`, `semester`, `studentId`, `phone`, `bio`, `createdAt`, `updatedAt` | `userId` unique; `email`; `role` |
| `tickets` | `ticketNumber` (unique), `userId`, `subject`, `description`, `category`, `status` (open\|in_progress\|resolved\|closed), `priority` (low\|medium\|high\|urgent), `assignedTo` (string\|null), `resolutionNote`, `studentName`, `studentId`, `department`, `createdAt`, `updatedAt`, `resolvedAt?` | `ticketNumber` unique; `userId+createdAt`; `status+createdAt`; `assignedTo+status`; `category` |
| `faqs` | `question`, `answer`, `category`, `published` (bool), `views` (int), `createdAt`, `updatedAt` | `category+published`; text index on `question+answer` |
| `conversations` | `userId`, `title`, `category`, `preview`, `messageCount`, `createdAt`, `updatedAt` | `userId+updatedAt` |
| `messages` | `conversationId` (string), `role` (user\|assistant), `content`, `createdAt` | `conversationId+createdAt` |
| `feedback` | `userId`, `rating` (int 1–5), `comment`, `ticketId` (string\|null), `createdAt` | `userId+createdAt`; `ticketId` (sparse) |

### Untouched collections

- Better Auth's `user`, `session`, `account`, `verification` — used only through
  the Better Auth adapter/`getSession`; never modified directly by app code.
- Legacy empty `users` collection — left as-is.

---

## Security

- **CORS**: only origins listed in `CLIENT_URL` (comma-separated), credentials
  enabled, no wildcard; mounted first so it also covers `/api/auth`.
- **Body limit**: `express.json({ limit: "100kb" })` → 413 above that.
- **Validation**: every body/query/param goes through Zod; unknown keys are
  stripped; search terms are regex-escaped before use in `$regex` queries.
- **Secrets**: env validated by name only; error responses never include stack
  traces or internals in production; tests assert the auth secret never appears
  in responses.
- **Auth**: no manual cookie handling anywhere; role/ownership decisions are
  made server-side from the database, never from client input.

---

## Testing

### Integration tests (Vitest + Supertest)

```bash
npm test           # single run
npm run test:watch # watch mode
```

- Run against a **dedicated test database** (`university-helpdesk-test`), which
  is dropped at suite start; `tests/setup.js` sets the DB name **before** any
  app module loads (dotenv does not override pre-set variables), and a guard
  refuses to run destructive setup against any other database.
- Real Better Auth flows: users are created via `/api/auth/sign-up/email` and
  the returned session cookie is replayed — cookies are never forged.
- **Result: 67/67 tests passing** covering: health, auth/session (401,
  tampered cookie, sign-out), profile (role bootstrap, no self-promotion,
  validation), FAQs (public/staff visibility, views, CRUD, authz), tickets
  (ownership 404s, staff listing/filters, status/assignment, closed→409,
  validation), conversations/messages (role forcing, cascade delete, authz),
  feedback (rating bounds, ticket ownership), and security/error handling
  (malformed JSON→400, oversized→413, CORS allow/deny, preflight, no
  `x-powered-by`, production 500 masking, duplicate-key→409).

### End-to-end smoke test (running server + real database)

```bash
npm start              # terminal 1
node scripts/smoke.mjs # terminal 2
```

Signs up a `smoke-test@nubt.test` user, exercises every resource endpoint and
authorization spot-check, then **removes everything it created** (including the
smoke user's auth documents). **Result: 20/20 checks passing.**

### Postman

Import [`postman/University-Helpdesk.postman_collection.json`](postman/University-Helpdesk.postman_collection.json):

1. Set the collection variable `baseUrl` (default `http://localhost:5000`).
2. Run **Auth → Sign in** first — Postman's cookie jar stores the session
   cookie for `localhost` and sends it with every subsequent request.
3. Requests that need `staff`/`admin` will 403 for a student account; see
   *How authentication works* for granting roles.

---

## Commands

| Command | Description |
|---|---|
| `npm install` | Install dependencies |
| `npm run dev` | Start with auto-restart on changes |
| `npm start` | Start the server |
| `npm test` | Run the integration test suite once |
| `npm run test:watch` | Run tests in watch mode |
| `node scripts/smoke.mjs` | End-to-end smoke test against a running server |

---

## Limitations & notes

- **No ticket replies/comments endpoint** — tickets carry status/priority/
  assignment only; conversation messages are the chat surface.
- **No server-side AI generation** — `POST /api/conversations/:id/messages`
  stores the user's message only (role forced to `user`); assistant replies are
  a future pipeline concern, and clients cannot spoof `assistant` messages.
- **No staff bootstrap env var** — `staff` must be set in the database
  (deliberate: no API path can grant it).
- **No demo/seed data** — collections start empty (no invented NUBT content).
  Create FAQs through `POST /api/faqs` as staff/admin or via Postman.
- **Better Auth features not configured**: email verification, password reset,
  OAuth — only email/password is enabled (matching the client).
- **Rate limiting**: Better Auth's built-in rate limiter is active only when
  `NODE_ENV=production`; app endpoints have no per-IP rate limiting yet.
- **Legacy `users` collection** is left untouched on purpose.
- The Next.js client is not yet wired to these APIs (it currently has its own
  Better Auth handler; see *Calling the API from the browser*).
