"use strict";
/* =============================================================================
   Auth primitives — no external dependencies, Node crypto only.
     - scrypt password hashing (PHC-ish string), constant-time verify
     - in-memory session store with absolute + idle expiry
     - per-session CSRF token
     - per-IP login rate limiting / lockout
   ============================================================================= */

const crypto = require("crypto");
const { promisify } = require("util");
const scrypt = promisify(crypto.scrypt);

/* ----------------------------- password hashing ------------------------------
   Async scrypt (runs on the libuv threadpool) so a login never blocks the
   single-threaded event loop for the whole KDF. */
const SCRYPT = { N: 131072, r: 8, p: 1, keylen: 64 };

async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = await scrypt(String(password), salt, SCRYPT.keylen, {
    N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p, maxmem: 128 * SCRYPT.N * SCRYPT.r * 2,
  });
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString("hex")}$${hash.toString("hex")}`;
}

async function verifyPassword(password, stored) {
  try {
    const [algo, N, r, p, saltHex, hashHex] = String(stored).split("$");
    if (algo !== "scrypt") return false;
    const salt = Buffer.from(saltHex, "hex");
    const expected = Buffer.from(hashHex, "hex");
    const got = await scrypt(String(password), salt, expected.length, {
      N: +N, r: +r, p: +p, maxmem: 128 * (+N) * (+r) * 2,
    });
    return got.length === expected.length && crypto.timingSafeEqual(got, expected);
  } catch {
    return false;
  }
}

/* --------------------------------- tokens ------------------------------------ */
function randomToken(bytes = 32) {
  return crypto.randomBytes(bytes).toString("base64url");
}

function safeEqual(a, b) {
  const ba = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

/* -------------------------------- sessions ----------------------------------- */
const SESSION_ABSOLUTE_MS = 8 * 60 * 60 * 1000; // 8h hard cap
const SESSION_IDLE_MS = 2 * 60 * 60 * 1000;      // 2h idle cap
const sessions = new Map(); // sid -> { created, last, ip, csrf }

function createSession(ip) {
  const sid = randomToken(32);
  const csrf = randomToken(32);
  const now = Date.now();
  sessions.set(sid, { created: now, last: now, ip, csrf });
  return { sid, csrf };
}

function getSession(sid) {
  if (!sid) return null;
  const s = sessions.get(sid);
  if (!s) return null;
  const now = Date.now();
  if (now - s.created > SESSION_ABSOLUTE_MS || now - s.last > SESSION_IDLE_MS) {
    sessions.delete(sid);
    return null;
  }
  s.last = now;
  return s;
}

function destroySession(sid) {
  if (sid) sessions.delete(sid);
}

/* ------------------------------ rate limiting -------------------------------- */
const LOGIN_MAX_FAILS = 6;
const LOGIN_LOCK_MS = 15 * 60 * 1000;
const LOGIN_DECAY_MS = 15 * 60 * 1000; // fails older than this decay away
const loginAttempts = new Map(); // ip -> { fails, first, lockUntil }

function loginLockedFor(ip) {
  const a = loginAttempts.get(ip);
  if (!a) return 0;
  if (a.lockUntil && a.lockUntil > Date.now()) {
    return Math.ceil((a.lockUntil - Date.now()) / 1000);
  }
  return 0;
}

function recordLoginFail(ip) {
  const now = Date.now();
  let a = loginAttempts.get(ip);
  if (!a || now - a.first > LOGIN_DECAY_MS) a = { fails: 0, first: now, lockUntil: 0 };
  a.fails += 1;
  if (a.fails >= LOGIN_MAX_FAILS) a.lockUntil = now + LOGIN_LOCK_MS;
  loginAttempts.set(ip, a);
}

function recordLoginSuccess(ip) {
  loginAttempts.delete(ip);
}

/* ------------------------------- housekeeping -------------------------------- */
const sweeper = setInterval(() => {
  const now = Date.now();
  for (const [sid, s] of sessions) {
    if (now - s.created > SESSION_ABSOLUTE_MS || now - s.last > SESSION_IDLE_MS) sessions.delete(sid);
  }
  for (const [ip, a] of loginAttempts) {
    if ((!a.lockUntil || a.lockUntil < now) && now - a.first > LOGIN_DECAY_MS) loginAttempts.delete(ip);
  }
}, 5 * 60 * 1000);
sweeper.unref && sweeper.unref();

module.exports = {
  hashPassword, verifyPassword, randomToken, safeEqual,
  createSession, getSession, destroySession,
  loginLockedFor, recordLoginFail, recordLoginSuccess,
  SESSION_ABSOLUTE_MS,
};
