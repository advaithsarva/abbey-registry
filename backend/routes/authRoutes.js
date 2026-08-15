// authRoutes.js — Auth Endpoints
const express = require('express');
const router  = express.Router();
const ctrl    = require('../controllers/authController');

router.post('/login',  ctrl.login);   // POST /api/auth/login  → sets session cookie
router.post('/logout', ctrl.logout);  // POST /api/auth/logout → clears it
router.get('/me',      ctrl.me);      // GET  /api/auth/me     → { authenticated }

module.exports = router;
