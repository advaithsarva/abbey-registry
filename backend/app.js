// ================================================================
// app.js  —  Main Server
// ================================================================
// This is the entry point. Run with:  npm start
// It starts Express, loads routes, and serves the frontend.
// ================================================================

const express = require('express');
const cors    = require('cors');
const path    = require('path');
const fs      = require('fs');
require('dotenv').config();

const app = express();

// Trust the reverse proxy's X-Forwarded-For so login throttling keys on the
// real client IP rather than the proxy's.
app.set('trust proxy', 1);

// ---- Middleware (runs on every request) ----
// The frontend is served by this same process, so same-origin requests need
// no CORS at all. cors() with no options answered every origin on the
// internet; ALLOWED_ORIGINS names the ones that actually need cross-origin
// access (the Flask NLP service in development, a separate frontend host if
// one is ever deployed). No credentials, so a cookie never rides along.
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || '')
  .split(',').map(s => s.trim()).filter(Boolean);
app.use(cors({ origin: ALLOWED_ORIGINS.length ? ALLOWED_ORIGINS : false }));
app.use(express.json());                        // parse JSON body
app.use(express.urlencoded({ extended: true })); // parse form data

// Sets req.isAdmin on every request. Blocks nothing on its own — the routes
// decide what to do with it.
const { attachAuth } = require('./auth');
app.use(attachAuth);

// ---- Serve uploaded images as static files ----
// e.g.  /uploads/my-image.jpg  → serves the file from /uploads/
// multer writes here but will not create the folder itself.
const UPLOAD_DIR = path.join(__dirname, '../uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });
app.use('/uploads', express.static(UPLOAD_DIR));
// The seed data points every sample artwork at /uploads/placeholder.jpg, but
// uploads/ is gitignored, so that file never exists and every card 404'd.
// When no real file has been uploaded under that name, serve the bundled
// placeholder artwork instead (an uploaded file still wins: static runs first).
app.get('/uploads/placeholder.jpg', (req, res) =>
  res.type('image/svg+xml').sendFile(path.join(__dirname, '../frontend/img/artwork-placeholder.svg')));

// ---- Serve the entire frontend folder ----
// e.g.  /gallery.html  → serves frontend/gallery.html
app.use(express.static(path.join(__dirname, '../frontend')));

// ---- Load routes ----
const artworkRoutes    = require('./routes/artworkRoutes');
const searchRoutes     = require('./routes/searchRoutes');
const artistRoutes     = require('./routes/artistRoutes');
const authRoutes       = require('./routes/authRoutes');
const exhibitionRoutes = require('./routes/exhibitionRoutes');

app.use('/api/artworks',    artworkRoutes);
app.use('/api/search',      searchRoutes);
app.use('/api/artists',     artistRoutes);
app.use('/api/auth',        authRoutes);
app.use('/api/exhibitions', exhibitionRoutes);

// ---- Start ----
// Only listen when run directly. When required — by the tests — just hand
// back the app so the caller can bind its own port.
if (require.main === module) {
  const PORT = process.env.PORT || 3000;
  app.listen(PORT, () => {
    console.log(`Server running at http://localhost:${PORT}`);
  });
}

module.exports = app;
