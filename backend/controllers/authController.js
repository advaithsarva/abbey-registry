// ================================================================
// authController.js — Admin Login
// ================================================================
// Checks the submitted username and password. If they are correct,
// sets a signed, HttpOnly session cookie that expires after 8 hours.
//
// Credentials come from .env — there are deliberately no defaults:
//
//   ADMIN_USER=...
//   ADMIN_PASS=...
//
// If either is unset the panel stays locked to everyone. A fallback
// credential in the source of a public repo is the same as no login.
// ================================================================

const auth = require('../auth');

// POST /api/auth/login
// Body: { username, password }
function login(req, res) {
  const ip = req.ip;

  const { locked, retryAfter } = auth.throttle(ip);
  if (locked) {
    return res.status(429).json({
      success: false,
      error:   `Too many failed attempts. Try again in ${Math.ceil(retryAfter / 60)} minutes.`
    });
  }

  const { username, password } = req.body || {};
  if (!username || !password) {
    return res.status(400).json({
      success: false,
      error:   'Please enter both username and password.'
    });
  }

  if (!auth.credentialsMatch(username, password)) {
    auth.recordFailure(ip);
    // Deliberately vague: never reveal which half was wrong, or whether
    // credentials are configured at all.
    return res.status(401).json({
      success: false,
      error:   'Invalid username or password.'
    });
  }

  auth.clearFailures(ip);
  auth.startSession(res);
  res.json({ success: true });
}

// POST /api/auth/logout
function logout(req, res) {
  auth.endSession(res);
  res.json({ success: true });
}

// GET /api/auth/me
// Lets the admin page decide whether to show the panel or bounce to
// login, without having to guess from a failed request.
function me(req, res) {
  res.json({ success: true, data: { authenticated: Boolean(req.isAdmin) } });
}

module.exports = { login, logout, me };
