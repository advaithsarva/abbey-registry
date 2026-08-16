# Saint Martin's Abbey — Artwork Registry

A full-stack collection management system for a monastery art registry. It
tracks artworks with complete records — artist, provenance, financial value,
condition reports, images, current location and publishing status — across a
public gallery, artist profiles, exhibitions, an NLP-backed search and a
staff-only admin panel.

**17 REST endpoints · 9-table normalised schema · 35 tests**

Every artwork carries an `is_published` flag. It is the single boundary between
what the public sees and what only staff see, and every read path is designed
around it. `provenance` (donor names, acquisition method) and `financial`
(appraised value, purchase cost) are the sensitive tables — a donor's identity
and what a piece is worth are exactly what a museum does not publish, so they
are stripped from responses to anonymous callers.

Unpublished artworks return **404 rather than 403**, because a 403 confirms the
record exists and would let someone enumerate ids to count the collection's
unreleased holdings.

Search runs through a Python Flask service ranking with BM25 and fuzzy
matching. If that service is offline, search falls back to SQL keyword matching
automatically, so it always works.

**Stack:** Node.js · Express · SQLite (`node:sqlite`) · vanilla HTML/CSS/JS ·
Python Flask + BM25/RapidFuzz · `node:test`

![Architecture Diagram](architecture.png)

## Setup

### 1. Install dependencies
```bash
npm install
```

### 2. Configure environment
```bash
cp .env.example .env
```
Then set your values:
```
PORT=3000
ADMIN_USER=admin
ADMIN_PASS=your-password-here
SESSION_SECRET=
NLP_URL=http://localhost:5000
```
`ADMIN_USER` and `ADMIN_PASS` are **required** — there are no defaults. If
either is unset the admin panel stays locked to everyone rather than falling
open. Generate a session secret with:
```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

### 3. Start the backend
```bash
npm start
```
The SQLite database is created and seeded automatically on first run. Open `http://localhost:3000`.

### 4. Run the tests
```bash
npm test
```
35 tests, no database file created — see [Tests](#tests).

### 5. Python NLP service (optional)
```bash
cd nlp
pip install -r requirements.txt
python app.py
```
If the Python service is offline, search falls back to SQL keyword matching automatically.

## NLP Search Engine

The search system is a custom two-stage retrieval pipeline built in Python (Flask), combining probabilistic ranking with fuzzy string matching for robust, typo-tolerant artwork discovery.

### Pipeline

**Stage 1 — Query Processing**

Input is tokenized, lowercased, and filtered of stop words. An art-domain synonym dictionary expands the query (e.g. `"painting"` also matches `"oil"`, `"acrylic"`, `"canvas"`).

**Stage 2 — Scoring**

Each artwork is scored using two complementary methods:

**BM25Okapi** (via `rank_bm25`) is a probabilistic relevance model that accounts for term frequency and document length, applied across a weighted multi-field corpus (title repeated 3×, artist 2.5×, medium 2×, description 1×).

**Weighted fuzzy matching** (via `RapidFuzz`) scores each query token against individual field tokens using edit-distance similarity, catching misspellings and partial matches above an 80% similarity threshold.

**Final score** combines both signals:
```
final = 0.6 × BM25_normalised + 0.4 × fuzzy_normalised
```

Results below a minimum relevance threshold are discarded. Top 20 ranked results are returned.

### Fallback
If the Python service is unavailable, the Node.js backend falls back to SQL `LIKE` keyword search automatically, ensuring search always works.

## Authentication

Signing in sets an HMAC-signed, `HttpOnly`, `SameSite=Strict` session cookie
that expires after 8 hours. The signature proves the cookie is genuine, so
there is no session store to run, and because the expiry sits inside the
signed payload a client cannot extend its own session. Built on `node:crypto`
alone — no `jsonwebtoken`, no `express-session`, no `cookie-parser`.

Five failed logins from one IP lock that IP out for 15 minutes. Credentials
are compared in constant time over SHA-256 digests, so neither the value nor
its length leaks through response timing.

| Method | URL | Auth | Description |
|--------|-----|------|-------------|
| POST | `/api/auth/login` | — | Body `{ username, password }`. Sets the session cookie |
| POST | `/api/auth/logout` | — | Clears it |
| GET | `/api/auth/me` | — | `{ authenticated: boolean }` |

## API Endpoints

The **Auth** column marks endpoints that require a session.

| Method | URL | Auth | Description |
|--------|-----|------|-------------|
| GET | `/api/artworks` | required | All artworks, including unpublished (admin) |
| GET | `/api/artworks/published` | — | Published artworks only |
| GET | `/api/artworks/:id` | — | Single artwork (narrowed when anonymous) |
| POST | `/api/artworks` | required | Create artwork |
| PATCH | `/api/artworks/:id/publish` | required | Toggle publish status |
| DELETE | `/api/artworks/:id` | required | Delete artwork |
| POST | `/api/artworks/:id/image` | required | Upload artwork image |
| GET | `/api/artists` | — | All artists |
| GET | `/api/artists/with-artworks` | — | Artists with artwork count |
| GET | `/api/artists/:id` | — | Single artist with their works |
| POST | `/api/artists` | required | Create artist |
| GET | `/api/exhibitions` | — | All exhibitions |
| POST | `/api/exhibitions` | required | Create exhibition |
| GET | `/api/search?q=...` | — | NLP / keyword search |

`GET /api/artworks/:id` is public but narrowed for anonymous visitors: an
unpublished artwork returns the same 404 as a missing one, and the internal
records — `financial` and `provenance` — are stripped. What a piece is worth
and who donated it stay behind the login.

## Tests

```bash
npm test
```

35 tests, and **no database file is created**. `test/api.test.js` swaps
`backend/db.js` out of `require.cache` for a fake that records the SQL it is
handed and returns whatever rows the test asks for. Everything downstream —
`helper.js`, the controllers, the routes, the Express app — is the real code,
exercised over real HTTP on an ephemeral port.

Uses the Node built-in test runner. No Jest, no supertest, no test
dependencies at all.

Coverage splits four ways: SQLite parameter binding (4), the SQL layer (12),
the HTTP layer (4), and authentication and data exposure (15) — including
that every protected endpoint 401s anonymously without reaching the database,
that a tampered cookie expiry is rejected, that lockout triggers on the sixth
failed login, and that unset credentials lock the panel rather than opening it.

## Notes

- All SQL uses parameterized queries; user input is never interpolated into a
  query string.
- Session cookies are only marked `Secure` when `NODE_ENV=production`, so set
  that — and serve over HTTPS — when deploying.
- Login throttling is in-process memory. Behind more than one process it needs
  a shared store such as Redis.
- Authentication is a single shared login, which suits one curator. Per-user
  accounts with roles would mean a `users` table and real password hashing;
  the boundary is isolated in `backend/auth.js` if you go there.
