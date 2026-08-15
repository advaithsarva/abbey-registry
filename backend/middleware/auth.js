// ================================================================
// auth.js — Admin Auth Middleware
// ================================================================
// Kept as the import path the route files already use. The actual
// session logic lives in backend/auth.js.
//
// This replaces the previous static Bearer token. That token never
// expired, was hardcoded in the source of a public repository, and was
// held in localStorage where any XSS could read it.
// ================================================================

module.exports = require('../auth').requireAuth;
