// ================================================================
// sqlite-bind.js — parameter coercion for node:sqlite
// ================================================================
// node:sqlite only binds null, number, bigint, string and Uint8Array.
// mysql2 happily accepted `undefined` and booleans, and this codebase was
// written against mysql2 — so leaving an optional field blank in the admin
// form used to fail the whole insert with:
//   "Provided value cannot be bound to SQLite parameter N"
//
// Its own module so it can be tested without opening a database.
// ================================================================

function toSqliteValue(value) {
  if (value === undefined || value === null) return null;
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (value instanceof Date)      return value.toISOString();
  return value;
}

module.exports = { toSqliteValue };
