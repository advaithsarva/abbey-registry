// ================================================================
// api.test.js — test suite for the Abbey artwork registry
// ================================================================
// Run with: npm test
//
// No database file is created. Before anything else loads, backend/db.js
// is replaced in require.cache with a fake whose .query() records the SQL
// it was handed and returns whatever rows the test wants. Everything
// downstream — helper.js, the controllers, the routes, the Express app —
// is the real code, exercised over real HTTP on an ephemeral port.
//
// Uses the Node built-in test runner. No Jest, no supertest.
// ================================================================

const { test, describe, before, after, beforeEach } = require('node:test');
const assert = require('node:assert');
const Module = require('node:module');

// Must be set before backend/auth.js loads — it reads SESSION_SECRET at
// module load. The credentials are read per call.
process.env.SESSION_SECRET = 'test-secret-not-used-anywhere-real';
process.env.ADMIN_USER     = 'test-admin';
process.env.ADMIN_PASS     = 'correct-horse-battery-staple';

// ---- Fake database ---------------------------------------------
const calls = [];
let handler = () => [[]];

const fakeDb = {
  query: async (sql, params = []) => {
    calls.push({ sql: sql.replace(/\s+/g, ' ').trim(), params });
    return handler(sql, params);
  }
};

// Plant the fake before helper.js / app.js are required, so the real
// db.js never runs — it would create and seed a SQLite file on import.
const dbPath = require.resolve('../backend/db');
const stub = new Module(dbPath, null);
stub.filename = dbPath;
stub.loaded   = true;
stub.exports  = fakeDb;
require.cache[dbPath] = stub;

const { toSqliteValue } = require('../backend/sqlite-bind');
const helper = require('../backend/services/helper');
const auth   = require('../backend/auth');
const app    = require('../backend/app');

beforeEach(() => {
  calls.length = 0;
  handler = () => [[]];
  auth._resetThrottle();
});

// ================================================================
// SQLite parameter binding
// ================================================================
describe('sqlite-bind', () => {

  test('undefined and null both become null', () => {
    // Regression: an optional field left blank in the admin form arrives as
    // undefined, which node:sqlite refuses to bind. Creating an artwork
    // without every field filled in used to fail with a 500.
    assert.strictEqual(toSqliteValue(undefined), null);
    assert.strictEqual(toSqliteValue(null), null);
  });

  test('booleans become 1 and 0', () => {
    // is_published is passed around as a boolean but stored as INTEGER.
    assert.strictEqual(toSqliteValue(true), 1);
    assert.strictEqual(toSqliteValue(false), 0);
  });

  test('dates become ISO strings', () => {
    assert.strictEqual(toSqliteValue(new Date('2026-01-15T00:00:00Z')), '2026-01-15T00:00:00.000Z');
  });

  test('values SQLite already accepts pass through untouched', () => {
    assert.strictEqual(toSqliteValue('Illuminated Vespers'), 'Illuminated Vespers');
    assert.strictEqual(toSqliteValue(4500.5), 4500.5);
    assert.strictEqual(toSqliteValue(0), 0);
    assert.strictEqual(toSqliteValue(''), '');
  });
});

// ================================================================
// SQL layer — backend/services/helper.js
// ================================================================
describe('helper.js — SQL layer', () => {

  test('keywordSearch gates the OR group on is_published', async () => {
    // AND binds tighter than OR, so without the parentheses the publish
    // gate would only apply to the artist-name branch and the public
    // search would leak unpublished work.
    await helper.keywordSearch('vespers');

    const { sql, params } = calls[0];
    assert.match(
      sql,
      /WHERE a\.is_published = TRUE AND \(a\.title LIKE \? OR a\.medium LIKE \? OR a\.description LIKE \? OR ar\.name LIKE \?\)/
    );
    assert.deepStrictEqual(params, ['%vespers%', '%vespers%', '%vespers%', '%vespers%']);
  });

  test('keywordSearch parameterizes the keyword instead of interpolating it', async () => {
    await helper.keywordSearch("'; DROP TABLE artwork; --");

    const { sql, params } = calls[0];
    assert.ok(!sql.includes('DROP TABLE'), 'keyword must never reach the SQL string');
    assert.strictEqual(params[0], "%'; DROP TABLE artwork; --%");
  });

  test('getPublishedArtworks filters to published rows', async () => {
    await helper.getPublishedArtworks();
    assert.match(calls[0].sql, /WHERE a\.is_published = TRUE/);
  });

  test('getArtworkById returns null and skips child queries when missing', async () => {
    const result = await helper.getArtworkById(999);

    assert.strictEqual(result, null);
    assert.strictEqual(calls.length, 1, 'must not query child tables for a missing artwork');
  });

  test('getArtworkById merges every related table into one object', async () => {
    handler = (sql) => {
      if (sql.includes('FROM artwork a'))        return [[{ artwork_id: 1, title: 'Lectio Divina' }]];
      if (sql.includes('FROM image'))            return [[{ image_id: 9 }]];
      if (sql.includes('FROM condition_report')) return [[{ condition_id: 3 }]];
      return [[]];
    };

    const art = await helper.getArtworkById(1);

    assert.strictEqual(art.title, 'Lectio Divina');
    assert.deepStrictEqual(art.images, [{ image_id: 9 }]);
    assert.deepStrictEqual(art.condition, [{ condition_id: 3 }]);
    assert.strictEqual(calls.length, 6, 'artwork + 5 related tables');
  });

  test('createArtwork inserts only the related rows it was given data for', async () => {
    handler = () => [{ insertId: 42 }];

    const id = await helper.createArtwork({
      accession_number: '2026-001',
      title: 'Untitled'
    });

    assert.strictEqual(id, 42);
    assert.strictEqual(calls.length, 1, 'no location/financial/provenance/condition data supplied');
    assert.match(calls[0].sql, /INSERT INTO artwork/);
  });

  test('createArtwork inserts each related table when data is supplied', async () => {
    handler = () => [{ insertId: 7 }];

    await helper.createArtwork({
      accession_number: '2026-002',
      title: 'Forest Compline',
      current_location: 'Chapter Room',
      value: 1000,
      donor: 'Anonymous',
      condition_text: 'Excellent'
    });

    const tables = calls.map(c => c.sql.match(/INSERT INTO (\w+)/)[1]);
    assert.deepStrictEqual(tables, [
      'artwork', 'location', 'financial', 'provenance', 'condition_report'
    ]);
    for (const c of calls.slice(1)) {
      assert.strictEqual(c.params[0], 7, 'child rows must carry the new artwork id');
    }
  });

  test('deleteArtwork removes child rows before the parent', async () => {
    await helper.deleteArtwork(5);

    const tables = calls.map(c => c.sql.match(/DELETE FROM (\w+)/)[1]);
    assert.deepStrictEqual(tables, [
      'image', 'location', 'provenance', 'financial',
      'condition_report', 'documentation', 'artwork'
    ]);
    // artwork last, or the foreign keys reject the delete
    assert.strictEqual(tables.at(-1), 'artwork');
    assert.ok(calls.every(c => c.params[0] === 5));
  });

  test('togglePublish passes params in (is_published, artwork_id) order', async () => {
    await helper.togglePublish(12, true);

    assert.match(calls[0].sql, /UPDATE artwork SET is_published = \? WHERE artwork_id = \?/);
    assert.deepStrictEqual(calls[0].params, [true, 12]);
  });

  test('getArtistById returns null for an unknown artist', async () => {
    assert.strictEqual(await helper.getArtistById(404), null);
  });

  test('getArtistById only returns that artist published works', async () => {
    handler = (sql) => sql.includes('FROM artist')
      ? [[{ artist_id: 2, name: 'Brother Paul Chen' }]]
      : [[]];

    await helper.getArtistById(2);

    assert.match(calls[1].sql, /WHERE a\.artist_id = \? AND a\.is_published = 1/);
  });

  test('getAllExhibitions is ordered by sort_order', async () => {
    await helper.getAllExhibitions();
    assert.match(calls[0].sql, /ORDER BY sort_order ASC/);
  });
});

// ================================================================
// HTTP layer
// ================================================================
describe('HTTP API', () => {
  let server;
  let base;
  let cookie;
  const realFetch = globalThis.fetch;

  // Node's fetch has no cookie jar, so the session is carried by hand.
  const send = (p, options = {}, withSession = true) => realFetch(base + p, {
    ...options,
    headers: {
      ...options.headers,
      ...(withSession && cookie ? { Cookie: cookie } : {})
    }
  });

  const get  = (p, withSession = true) => send(p, {}, withSession);
  const post = (p, body, withSession = true) => send(p, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  }, withSession);

  before(async () => {
    server = app.listen(0);
    await new Promise(resolve => server.once('listening', resolve));
    base = `http://127.0.0.1:${server.address().port}`;

    const res = await post('/api/auth/login', {
      username: process.env.ADMIN_USER,
      password: process.env.ADMIN_PASS
    }, false);
    assert.strictEqual(res.status, 200, 'test setup: admin login must succeed');
    cookie = res.headers.getSetCookie()[0].split(';')[0];
  });

  after(() => {
    globalThis.fetch = realFetch;
    server.close();
  });

  test('GET /api/artworks/published is public', async () => {
    handler = () => [[{ artwork_id: 1, title: 'Public piece' }]];

    const res = await get('/api/artworks/published', false);

    assert.strictEqual(res.status, 200);
    assert.match(calls[0].sql, /is_published = TRUE/);
  });

  test('GET /api/exhibitions is public', async () => {
    assert.strictEqual((await get('/api/exhibitions', false)).status, 200);
  });

  test('POST /api/artworks creates and returns the new id', async () => {
    handler = () => [{ insertId: 101 }];

    const res  = await post('/api/artworks', { accession_number: '2026-009', title: 'New' });
    const body = await res.json();

    assert.strictEqual(res.status, 201);
    assert.strictEqual(body.artwork_id, 101);
  });

  test('a 500 from the database is reported, not thrown', async () => {
    handler = () => { throw new Error('database is locked'); };

    const res  = await get('/api/artworks');
    const body = await res.json();

    assert.strictEqual(res.status, 500);
    assert.match(body.error, /database is locked/);
  });

  // ================================================================
  // Admin authentication
  // ================================================================
  describe('auth', () => {

    test('every admin endpoint refuses an anonymous caller', async () => {
      const guarded = [
        ['GET',    '/api/artworks'],
        ['POST',   '/api/artworks'],
        ['PATCH',  '/api/artworks/1/publish'],
        ['DELETE', '/api/artworks/1'],
        ['POST',   '/api/artworks/1/image'],
        ['POST',   '/api/artists'],
        ['POST',   '/api/exhibitions']
      ];

      for (const [method, path] of guarded) {
        const res = await send(path, {
          method,
          headers: { 'Content-Type': 'application/json' },
          body: method === 'GET' ? undefined : '{}'
        }, false);

        assert.strictEqual(res.status, 401, `${method} ${path} should be 401`);
      }

      assert.strictEqual(calls.length, 0, 'no admin request may reach the database');
    });

    test('the old Bearer token no longer works', async () => {
      // The previous auth accepted this token, hardcoded in a public repo.
      const res = await send('/api/artworks', {
        headers: { Authorization: 'Bearer abbey-admin-token-2026' }
      }, false);

      assert.strictEqual(res.status, 401);
    });

    test('login rejects the wrong password without leaking why', async () => {
      const res  = await post('/api/auth/login', { username: 'test-admin', password: 'wrong' }, false);
      const body = await res.json();

      assert.strictEqual(res.status, 401);
      assert.strictEqual(body.error, 'Invalid username or password.');
      assert.ok(!res.headers.getSetCookie().length, 'must not issue a session');
    });

    test('login rejects the wrong username with the same message', async () => {
      const res  = await post('/api/auth/login', { username: 'nope', password: process.env.ADMIN_PASS }, false);
      const body = await res.json();

      assert.strictEqual(res.status, 401);
      assert.strictEqual(body.error, 'Invalid username or password.');
    });

    test('login requires both fields', async () => {
      assert.strictEqual((await post('/api/auth/login', {}, false)).status, 400);
      assert.strictEqual((await post('/api/auth/login', { username: 'a' }, false)).status, 400);
    });

    test('login issues an HttpOnly, SameSite=Strict cookie', async () => {
      const res = await post('/api/auth/login', {
        username: process.env.ADMIN_USER,
        password: process.env.ADMIN_PASS
      }, false);

      assert.strictEqual(res.status, 200);

      const setCookie = res.headers.getSetCookie()[0];
      assert.match(setCookie, /^abbey_session=/);
      assert.match(setCookie, /HttpOnly/i);
      assert.match(setCookie, /SameSite=Strict/i);

      const body = await res.json();
      assert.strictEqual(body.token, undefined, 'no token should be handed to the browser');
    });

    test('/api/auth/me reports the session state', async () => {
      const anon = await (await get('/api/auth/me', false)).json();
      assert.strictEqual(anon.data.authenticated, false);

      const admin = await (await get('/api/auth/me')).json();
      assert.strictEqual(admin.data.authenticated, true);
    });

    test('logout clears the cookie', async () => {
      const res = await post('/api/auth/logout', {});

      assert.strictEqual(res.status, 200);
      assert.match(res.headers.getSetCookie()[0], /^abbey_session=;/);
    });

    test('a tampered expiry does not extend the session', async () => {
      const mac    = cookie.split('.')[1];
      const forged = `abbey_session=${Date.now() + 10 * 365 * 24 * 3600 * 1000}.${mac}`;

      const res = await send('/api/artworks', { headers: { Cookie: forged } }, false);

      assert.strictEqual(res.status, 401);
    });

    test('a garbage cookie is rejected, not crashed on', async () => {
      for (const value of ['abbey_session=', 'abbey_session=nonsense', 'abbey_session=1.2.3']) {
        const res = await send('/api/artworks', { headers: { Cookie: value } }, false);
        assert.strictEqual(res.status, 401, `${value} should be 401`);
      }
    });

    test('repeated failed logins are locked out', async () => {
      auth._resetThrottle();

      for (let i = 0; i < 5; i++) {
        const res = await post('/api/auth/login', { username: 'test-admin', password: 'wrong' }, false);
        assert.strictEqual(res.status, 401, `attempt ${i + 1} should be a plain rejection`);
      }

      assert.strictEqual((await post('/api/auth/login', { username: 'test-admin', password: 'wrong' }, false)).status, 429);

      // Even the correct password is refused while locked out.
      const correct = await post('/api/auth/login', {
        username: process.env.ADMIN_USER,
        password: process.env.ADMIN_PASS
      }, false);
      assert.strictEqual(correct.status, 429);

      auth._resetThrottle();
    });

    test('unset credentials lock the panel rather than opening it', async () => {
      const user = process.env.ADMIN_USER;
      const pass = process.env.ADMIN_PASS;
      delete process.env.ADMIN_USER;
      delete process.env.ADMIN_PASS;

      try {
        const res = await post('/api/auth/login', { username: 'admin', password: 'stmartins2026' }, false);
        assert.strictEqual(res.status, 401, 'no credentials configured must mean locked, not open');
      } finally {
        process.env.ADMIN_USER = user;
        process.env.ADMIN_PASS = pass;
      }
    });
  });

  // ================================================================
  // What an anonymous visitor is allowed to see
  // ================================================================
  describe('public artwork detail is narrowed', () => {

    const withRecords = (sql) => {
      if (sql.includes('FROM artwork a'))  return [[{ artwork_id: 1, title: 'Illuminated Vespers', is_published: 1 }]];
      if (sql.includes('FROM financial'))  return [[{ value: 4500 }]];
      if (sql.includes('FROM provenance')) return [[{ donor: 'Sister Anne Marguerite OSB' }]];
      return [[]];
    };

    test('valuation and donor are stripped for anonymous visitors', async () => {
      handler = withRecords;

      const body = await (await get('/api/artworks/1', false)).json();

      assert.strictEqual(body.data.title, 'Illuminated Vespers');
      assert.strictEqual(body.data.financial, undefined, 'valuation must not be public');
      assert.strictEqual(body.data.provenance, undefined, 'donor identity must not be public');
    });

    test('an admin still sees the internal records', async () => {
      handler = withRecords;

      const body = await (await get('/api/artworks/1')).json();

      assert.deepStrictEqual(body.data.financial, [{ value: 4500 }]);
      assert.deepStrictEqual(body.data.provenance, [{ donor: 'Sister Anne Marguerite OSB' }]);
    });

    test('an unpublished artwork looks like it does not exist', async () => {
      handler = (sql) => sql.includes('FROM artwork a')
        ? [[{ artwork_id: 2, title: 'Draft', is_published: 0 }]]
        : [[]];

      const res  = await get('/api/artworks/2', false);
      const body = await res.json();

      assert.strictEqual(res.status, 404);
      // Same message as a genuinely missing id — no existence leak.
      assert.strictEqual(body.error, 'Not found');
    });
  });
});

// ================================================================
// Frontend escaping
// ================================================================
// esc() and escUrl() live in frontend/js/api.js, which is a plain script
// loaded by every page rather than a module. Evaluating the file here in a
// throwaway scope is enough to get at them without adding a build step or a
// DOM library: every list and detail view in the frontend interpolates
// database text into innerHTML, so these two functions are the only thing
// standing between a hostile artwork title and every visitor's browser.

describe('frontend escaping', () => {
  const src = require('node:fs').readFileSync(
    require('node:path').join(__dirname, '../frontend/js/api.js'), 'utf8');
  // The file ends in navbar code that touches document/window; take only the
  // two helpers, which sit at the top above any DOM access.
  const helpers = src.slice(0, src.indexOf('// ============', src.indexOf('function escUrl')));
  const { esc, escUrl } = new Function(`${helpers}; return { esc, escUrl };`)();

  test('esc neutralises the five HTML-significant characters', () => {
    assert.equal(esc('"><img src=x onerror=alert(1)>'),
                 '&quot;&gt;&lt;img src=x onerror=alert(1)&gt;');
    assert.equal(esc("O'Keeffe & Sons"), 'O&#39;Keeffe &amp; Sons');
  });

  test('esc renders null and undefined as empty, not as the word', () => {
    assert.equal(esc(null), '');
    assert.equal(esc(undefined), '');
    assert.equal(esc(0), '0');           // a real value, not falsy-blanked
  });

  test('escUrl keeps the URLs the app actually stores', () => {
    assert.equal(escUrl('/uploads/1699-ab12.jpg'), '/uploads/1699-ab12.jpg');
    assert.equal(escUrl('https://cdn.example.org/a.png'), 'https://cdn.example.org/a.png');
  });

  test('escUrl drops script URLs, which escaping alone would not stop', () => {
    // Nothing in `javascript:alert(1)` is an HTML-significant character, so
    // esc() would pass it through unchanged and into an href.
    assert.equal(escUrl('javascript:alert(1)'), '');
    assert.equal(escUrl('data:text/html,<script>alert(1)</script>'), '');
  });

  test('escUrl drops quotes, for the URL that lands in an inline handler', () => {
    // artwork.js interpolates an image URL into onclick="switchImage('...')".
    // The HTML parser decodes entities before the JS is parsed, so esc()'s
    // &#39; would turn back into a quote and close the string.
    assert.equal(escUrl("https://x/a.png'+alert(1)+'"), '');
    assert.equal(escUrl('a.jpg" onerror=alert(1)'), '');
  });

  test('a title bound for an inline handler survives both parsers', () => {
    // admin.js renders onclick="deleteArtwork(id, ${esc(JSON.stringify(t))})".
    // JSON.stringify escapes for JS, esc escapes for the attribute; after the
    // HTML parser decodes the entities, JS must still see one string.
    const hostile = 'Sunrise" onmouseover="alert(1)';
    const attr = esc(JSON.stringify(hostile));
    assert.ok(!attr.includes('"'), 'no raw quote may reach the attribute');
    const decoded = attr.replace(/&quot;/g, '"').replace(/&#39;/g, "'")
                        .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
                        .replace(/&amp;/g, '&');
    assert.equal(JSON.parse(decoded), hostile);
  });
});
