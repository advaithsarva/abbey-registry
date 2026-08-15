// ================================================================
// auth.js  —  Admin Authentication
// ================================================================
// Logging in sets an HMAC-signed, HttpOnly session cookie. The
// signature is what proves the cookie is ours, so there is no
// session store to run. The expiry is inside the signed payload,
// so a client cannot extend its own session.
//
// Built entirely on node:crypto — no jsonwebtoken, no
// express-session, no cookie-parser.
// ================================================================

const crypto = require('node:crypto');

const COOKIE_NAME = 'abbey_session';
const TTL_MS      = 8 * 60 * 60 * 1000; // 8 hours

// Generated per boot when unset, so a restart logs admins out.
// Set SESSION_SECRET in .env once you run more than one process, or the
// processes would sign with different keys and reject each other's cookies.
const SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

if (!process.env.SESSION_SECRET && process.env.NODE_ENV === 'production') {
  console.warn('Warning: SESSION_SECRET is not set — admin sessions will not survive a restart');
}

// ---- credentials -----------------------------------------------
// No default username or password on purpose. This repo is public: a
// fallback credential in the source is the same as having no login at
// all. Unset config means the panel is locked, never open.

// SHA-256 both sides before comparing — timingSafeEqual throws on a length
// mismatch, and comparing raw strings would leak the length through timing.
const digest = (value) => crypto.createHash('sha256').update(String(value)).digest();

function credentialsMatch(username, password) {
  const user = process.env.ADMIN_USER;
  const pass = process.env.ADMIN_PASS;

  if (!user || !pass) return false;

  // Both compared unconditionally so the timing does not reveal which
  // half was wrong.
  const userOk = crypto.timingSafeEqual(digest(username), digest(user));
  const passOk = crypto.timingSafeEqual(digest(password), digest(pass));
  return userOk && passOk;
}

const isConfigured = () => Boolean(process.env.ADMIN_USER && process.env.ADMIN_PASS);

// ---- session token ---------------------------------------------
// Format: "<expiry-ms>.<hmac of expiry>"

const sign = (value) =>
  crypto.createHmac('sha256', SECRET).update(String(value)).digest('hex');

function issueToken() {
  const expires = Date.now() + TTL_MS;
  return `${expires}.${sign(expires)}`;
}

function verifyToken(token) {
  if (typeof token !== 'string') return false;

  const [expires, mac] = token.split('.');
  if (!expires || !mac) return false;

  const expected = sign(expires);
  if (mac.length !== expected.length) return false;
  if (!crypto.timingSafeEqual(Buffer.from(mac), Buffer.from(expected))) return false;

  return Number(expires) > Date.now();
}

// ---- cookies ----------------------------------------------------
// res.cookie() is built into Express; only reading needs doing by hand.

function readCookie(req, name) {
  const header = req.headers.cookie;
  if (!header) return null;

  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq < 0) continue;
    if (part.slice(0, eq).trim() === name) {
      return decodeURIComponent(part.slice(eq + 1).trim());
    }
  }
  return null;
}

const cookieOptions = () => ({
  httpOnly: true,                                  // not readable from JS, so XSS cannot steal it
  sameSite: 'strict',                              // blocks CSRF on the write routes
  secure:   process.env.NODE_ENV === 'production', // HTTPS-only once deployed
  path:     '/'
});

const startSession = (res) =>
  res.cookie(COOKIE_NAME, issueToken(), { ...cookieOptions(), maxAge: TTL_MS });

const endSession = (res) => res.clearCookie(COOKIE_NAME, cookieOptions());

// ---- login throttling -------------------------------------------
// In-memory, per-process, fixed window. Behind more than one process this
// needs a shared store such as Redis; until then a Map is the whole feature.

const MAX_ATTEMPTS = 5;
const LOCKOUT_MS   = 15 * 60 * 1000;
const attempts     = new Map(); // ip -> { count, resetAt }

function throttle(ip) {
  const now   = Date.now();
  const entry = attempts.get(ip);

  if (!entry || now > entry.resetAt) {
    attempts.set(ip, { count: 0, resetAt: now + LOCKOUT_MS });
    return { locked: false };
  }
  if (entry.count >= MAX_ATTEMPTS) {
    return { locked: true, retryAfter: Math.ceil((entry.resetAt - now) / 1000) };
  }
  return { locked: false };
}

const recordFailure = (ip) => { const e = attempts.get(ip); if (e) e.count += 1; };
const clearFailures = (ip) => attempts.delete(ip);

// ---- middleware --------------------------------------------------

// Sets req.isAdmin on every request without blocking any of them, so public
// routes can quietly narrow what they return.
function attachAuth(req, res, next) {
  req.isAdmin = verifyToken(readCookie(req, COOKIE_NAME));
  next();
}

// Blocks the request unless a valid session cookie is present.
function requireAuth(req, res, next) {
  if (req.isAdmin) return next();
  res.status(401).json({
    success: false,
    error:   'Unauthorized — please log in to the admin panel.'
  });
}

module.exports = {
  COOKIE_NAME,
  credentialsMatch,
  isConfigured,
  startSession,
  endSession,
  throttle,
  recordFailure,
  clearFailures,
  attachAuth,
  requireAuth,
  // test seam — lets the suite start from a clean throttle window
  _resetThrottle: () => attempts.clear()
};
