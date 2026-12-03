// ================================================================
// ui.test.js: regression checks for the 2026-12-03 UI fixes
// ================================================================
// Static checks on the shipped HTML/CSS plus one HTTP check, so they run
// in CI without a browser. The browser-level checks (no sideways scroll at
// 390px and 320px, Login reachable, measured contrast) are in the
// impeccable-ui probe run recorded under engineering/evidence/phaseE/.
//
// Same fake-db setup as api.test.js: no database file is created.
// ================================================================

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert');
const Module = require('node:module');
const fs = require('node:fs');
const path = require('node:path');

process.env.SESSION_SECRET = process.env.SESSION_SECRET || 'test-secret-not-used-anywhere-real';

const dbPath = require.resolve('../backend/db');
if (!require.cache[dbPath]) {
  const stub = new Module(dbPath, null);
  stub.filename = dbPath;
  stub.loaded = true;
  stub.exports = { query: async () => [[]] };
  require.cache[dbPath] = stub;
}

const FRONT = path.join(__dirname, '..', 'frontend');
const css = fs.readFileSync(path.join(FRONT, 'css', 'style.css'), 'utf8');
const pages = fs.readdirSync(FRONT).filter(f => f.endsWith('.html'));
const read = f => fs.readFileSync(path.join(FRONT, f), 'utf8');

// WCAG 2.x relative luminance and contrast ratio
function lum(hex) {
  const c = hex.replace('#', '').match(/../g).map(h => parseInt(h, 16) / 255)
    .map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
function contrast(a, b) {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}
function token(name) {
  const m = css.match(new RegExp('--' + name + ':\\s*(#[0-9a-fA-F]{6})'));
  assert.ok(m, 'token --' + name + ' not found');
  return m[1];
}
// rgba(255,255,255,a) composited on a solid background
function whiteAlphaOn(alpha, bg) {
  const b = bg.replace('#', '').match(/../g).map(h => parseInt(h, 16));
  return '#' + b.map(v => Math.round(255 * alpha + v * (1 - alpha)).toString(16).padStart(2, '0')).join('');
}

describe('contrast of the colour tokens (WCAG AA, 4.5:1 for body-size text)', () => {
  for (const bg of ['bg', 'surface', 'surface2']) {
    test('--muted on --' + bg, () => {
      assert.ok(contrast(token('muted'), token(bg)) >= 4.5);
    });
    test('--accent on --' + bg, () => {
      assert.ok(contrast(token('accent'), token(bg)) >= 4.5);
    });
  }
  test('footer heading colour on the dark footer', () => {
    const rule = css.match(/\.footer-col h4\s*\{[^}]*\}/)[0];
    const name = rule.match(/color:\s*var\(--([\w-]+)\)/)[1];
    assert.ok(contrast(token(name), token('text')) >= 4.5);
  });
  test('footer body text on the dark footer', () => {
    const rule = css.match(/\.site-footer\s*\{[^}]*\}/)[0];
    const alpha = Number(rule.match(/color:\s*rgba\(255,\s*255,\s*255,\s*([\d.]+)\)/)[1]);
    assert.ok(contrast(whiteAlphaOn(alpha, token('text')), token('text')) >= 4.5);
  });
});

describe('search inputs have real labels', () => {
  for (const page of pages) {
    const html = read(page);
    const inputs = [...html.matchAll(/<input\b[^>]*\bid="([^"]*search[^"]*)"[^>]*>/g)];
    for (const [tag, id] of inputs) {
      test(page + ' #' + id, () => {
        const labelled = new RegExp('<label[^>]*\\bfor="' + id + '"').test(html) || /aria-label(ledby)?="[^"]+"/.test(tag);
        assert.ok(labelled, 'no <label for> or aria-label');
      });
    }
  }
});

describe('mobile navigation', () => {
  for (const page of pages) {
    const html = read(page);
    if (!html.includes('id="hamburger"')) continue;
    test(page + ': menu button is a named, focusable button', () => {
      assert.match(html, /<button class="hamburger" id="hamburger" type="button" aria-label="Menu" aria-expanded="false" aria-controls="nav-links">/);
      assert.match(html, /class="nav-links" id="nav-links"/);
    });
  }
  test('at 768px and below the bar collapses search to an icon and lets the logo shrink', () => {
    const mobile = css.slice(css.indexOf('@media (max-width: 768px)'));
    assert.match(mobile, /\.nav-search-input\s*\{\s*width:\s*0/);
    assert.match(mobile, /\.nav-search:focus-within\s*\{/);
    assert.match(mobile, /\.nav-logo\s*\{[^}]*min-width:\s*0/);
  });
  test('home page grids collapse at 768px (their inline styles are fixed-width)', () => {
    const html = read('index.html');
    assert.match(html, /class="home-split" style="display:grid;grid-template-columns:1fr 420px/);
    assert.match(html, /class="home-values" style="display:grid;grid-template-columns:repeat\(3,1fr\)/);
    const mobile = css.slice(css.indexOf('@media (max-width: 768px)'));
    assert.match(mobile, /\.home-split\s*\{\s*grid-template-columns:\s*1fr !important/);
    assert.match(mobile, /\.home-values\s*\{\s*grid-template-columns:\s*1fr 1fr !important/);
  });
  test('gallery search input can shrink below its default width', () => {
    assert.match(css, /\.gallery-search-bar input \{[^}]*width:\s*0;[^}]*min-width:\s*0/);
  });
});

describe('placeholder artwork image', () => {
  let server, base;
  before(async () => {
    const app = require('../backend/app');
    await new Promise(r => { server = app.listen(0, '127.0.0.1', r); });
    base = 'http://127.0.0.1:' + server.address().port;
  });
  after(() => server && server.close());

  test('GET /uploads/placeholder.jpg returns an image, not 404', async () => {
    const r = await fetch(base + '/uploads/placeholder.jpg');
    assert.strictEqual(r.status, 200);
    assert.match(r.headers.get('content-type'), /^image\/svg\+xml/);
    assert.match(await r.text(), /<svg/);
  });
  test('other missing uploads still 404', async () => {
    const r = await fetch(base + '/uploads/does-not-exist.jpg');
    assert.strictEqual(r.status, 404);
  });
});
