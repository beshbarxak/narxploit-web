"use strict";
/* =============================================================================
   NarXploit admin server — Node http server with PostgreSQL registration storage.

   Serves:
     - the public static site (allowlisted paths only)
     - /admin  (the CRUD panel UI)
     - /api/*  (auth + content CRUD)

   Security posture:
     - binds to 127.0.0.1 by default (not exposed to the network)
     - session cookies: HttpOnly, SameSite=Strict, (Secure behind https)
     - CSRF token required for state-changing requests
     - JSON Content-Type required for writes (blocks classic form CSRF)
     - per-IP login rate limiting
     - strict allowlist static serving (no traversal, secrets never served)
     - security headers + CSP
     - request body size limit; schema validation on every write
   ============================================================================= */

const http = require("http");
const fs = require("fs");
const net = require("net");
const path = require("path");

const auth = require("./lib/auth");
const { loadContent, saveContent } = require("./lib/content");
const { SCHEMA, ADMIN_SECTIONS, ORDER } = require("./lib/schema");
const { validateContent } = require("./lib/validate");
const registrations = require("./lib/registrations");
const email = require("./lib/email");
const event = require("./lib/event");

const ROOT = path.resolve(__dirname, "..");
const ADMIN_DIR = path.join(__dirname, "..", "admin");
const CONFIG_PATHS = [
  process.env.ADMIN_CONFIG_PATH,
  "/etc/secrets/admin-config.json",
  path.join(ROOT, "admin-config.json"),
].filter(Boolean);

const ON_RENDER = process.env.RENDER === "true";
const PORT = parseInt(process.env.PORT || "4321", 10);
const HOST = process.env.HOST || (ON_RENDER ? "0.0.0.0" : "127.0.0.1");
const FORCE_SECURE = process.env.SECURE_COOKIES === "1" || ON_RENDER;
const TRUST_PROXY = process.env.TRUST_PROXY === "1" || ON_RENDER; // only trust X-Forwarded-* on known proxy deployments
const BODY_LIMIT = 512 * 1024; // 512 KB
const INLINE_BOOT_HASH = "sha256-tuKyZn/3ycw/MNMDii/kvSPrelo6SCsJSecqb1n2neg="; // index.html bootstrap script

/* ------------------------------- config -------------------------------------- */
let config = null;
async function loadConfig() {
  const envPassword = process.env.ADMIN_PASSWORD;
  if (envPassword != null) {
    if (envPassword.length < 16) {
      throw new Error("ADMIN_PASSWORD must contain at least 16 characters");
    }
    config = { passwordHash: await auth.hashPassword(envPassword) };
    delete process.env.ADMIN_PASSWORD;
    return;
  }

  for (const configPath of CONFIG_PATHS) {
    try {
      const candidate = JSON.parse(fs.readFileSync(configPath, "utf8"));
      if (candidate.passwordHash) {
        config = candidate;
        return;
      }
    } catch { /* try the next supported location */ }
  }
}

/* ------------------------------- helpers ------------------------------------- */
const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".webmanifest": "application/manifest+json",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/plain; charset=utf-8",
};

function securityHeaders(res, { admin = false } = {}) {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
  res.setHeader("Permissions-Policy", "geolocation=(), microphone=(), camera=()");
  if (admin) {
    res.setHeader("Content-Security-Policy",
      "default-src 'self'; base-uri 'none'; frame-ancestors 'none'; object-src 'none'; " +
      "img-src 'self' data:; style-src 'self'; script-src 'self'; connect-src 'self'; form-action 'self'");
    res.setHeader("Cache-Control", "no-store");
  } else {
    // Public pages: no 'unsafe-inline' for scripts (blocks injected inline event handlers).
    // The single inline bootstrap script is allowlisted by hash. Inline style attributes remain.
    res.setHeader("Content-Security-Policy",
      "default-src 'self'; base-uri 'none'; frame-ancestors 'none'; object-src 'none'; " +
      `img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self' '${INLINE_BOOT_HASH}'; connect-src 'self'; form-action 'self'`);
  }
}

function parseCookies(req) {
  const out = {};
  const raw = req.headers.cookie;
  if (!raw) return out;
  for (const part of raw.split(";")) {
    const i = part.indexOf("=");
    if (i < 0) continue;
    out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

function sessionCookie(req, sid, maxAgeSec) {
  const https = FORCE_SECURE || (TRUST_PROXY && req.headers["x-forwarded-proto"] === "https");
  let c = `sid=${sid}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAgeSec}`;
  if (https) c += "; Secure";
  return c;
}
function clearCookie(req) {
  const https = FORCE_SECURE || (TRUST_PROXY && req.headers["x-forwarded-proto"] === "https");
  let c = "sid=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0";
  if (https) c += "; Secure";
  return c;
}

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(body);
}

async function notifyCaptain(registration, type) {
  try {
    const notification = await email.sendRegistrationEmail(registration, type);
    if (notification.queued) {
      try { await registrations.recordNotification(registration.id, notification); }
      catch (error) {
        console.error(`[mail:${type}] queued but could not save delivery metadata for ${registration.id}:`, error.message);
      }
    }
    return notification;
  } catch (error) {
    console.error(`[mail:${type}] could not queue notification for ${registration.id}:`, error.message);
    return {
      queued: false,
      skipped: false,
      type,
      error: "The captain email could not be queued. Check the server mail log.",
    };
  }
}

function clientIp(req) {
  const validIp = (value) => {
    const candidate = String(value || "").trim();
    return net.isIP(candidate) ? candidate : null;
  };

  // Only deployment-controlled proxy headers are trusted. nginx overwrites
  // X-Real-IP and X-Forwarded-For instead of preserving client-supplied values.
  if (TRUST_PROXY) {
    const realIp = validIp(req.headers["x-real-ip"]);
    if (realIp) return realIp;
    const xff = req.headers["x-forwarded-for"];
    if (xff) {
      const chain = String(xff).split(",");
      for (let index = chain.length - 1; index >= 0; index -= 1) {
        const ip = validIp(chain[index]);
        if (ip) return ip;
      }
    }
  }
  return validIp(req.socket.remoteAddress) || "unknown";
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const ct = (req.headers["content-type"] || "").split(";")[0].trim();
    if (ct !== "application/json") return reject({ status: 415, msg: "Content-Type must be application/json" });
    let size = 0;
    const chunks = [];
    req.on("data", (c) => {
      size += c.length;
      if (size > BODY_LIMIT) { reject({ status: 413, msg: "payload too large" }); req.destroy(); return; }
      chunks.push(c);
    });
    req.on("end", () => {
      try { resolve(JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}")); }
      catch { reject({ status: 400, msg: "invalid JSON" }); }
    });
    req.on("error", () => reject({ status: 400, msg: "request error" }));
  });
}

function getAuthedSession(req) {
  const cookies = parseCookies(req);
  return auth.getSession(cookies.sid);
}

/* ----------------------------- static serving -------------------------------- */
function safeName(name) { return /^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(name) && !name.includes(".."); }

function sendFile(req, res, absPath, { admin = false } = {}) {
  fs.stat(absPath, (err, st) => {
    if (err || !st.isFile()) { securityHeaders(res, { admin }); sendJson(res, 404, { error: "not found" }); return; }
    securityHeaders(res, { admin });
    if (!admin) {
      // content.js must always reflect the latest edits (never cache); HTML revalidates; assets cache.
      const base = path.basename(absPath);
      res.setHeader("Cache-Control",
        base === "content.js" ? "no-store" :
        base.endsWith(".html") ? "no-cache" : "public, max-age=3600");
    }
    res.setHeader("Last-Modified", st.mtime.toUTCString());
    res.setHeader("Content-Type", MIME[path.extname(absPath).toLowerCase()] || "application/octet-stream");
    res.setHeader("Content-Length", st.size);
    if (req.method === "HEAD") { res.writeHead(200); res.end(); return; }
    res.writeHead(200);
    fs.createReadStream(absPath).pipe(res);
  });
}

// Allowlist: only these public paths are ever served from the project root.
function resolvePublic(pathname) {
  if (pathname === "/" || pathname === "/index.html") return path.join(ROOT, "index.html");
  if (pathname === "/register" || pathname === "/register.html") return path.join(ROOT, "register.html");
  if (pathname === "/guest-register" || pathname === "/guest-register.html")
    return path.join(ROOT, "guest-register.html");
  if (pathname === "/data/content.js") return path.join(ROOT, "data", "content.js");
  if (pathname.startsWith("/assets/")) {
    const rel = pathname.replace(/^\/+/, "");
    const abs = path.resolve(ROOT, rel);
    const base = path.join(ROOT, "assets") + path.sep;
    if (abs.startsWith(base)) return abs;
  }
  return null;
}

function resolveAdmin(pathname) {
  if (pathname === "/admin" || pathname === "/admin/" || pathname === "/admin/index.html")
    return path.join(ADMIN_DIR, "index.html");
  if (pathname.startsWith("/admin/")) {
    const name = pathname.slice("/admin/".length);
    if (safeName(name) && /\.(css|js|svg|html)$/.test(name)) return path.join(ADMIN_DIR, name);
  }
  return null;
}

/* --------------------------------- routes ------------------------------------ */
async function handleApi(req, res, pathname) {
  // ---- public CTF team registration (strict validation + per-IP rate limit) ----
  if (pathname === "/api/register" && req.method === "POST") {
    let flagship = {};
    try { flagship = loadContent().flagship || {}; } catch { /* use the fixed fallback deadline */ }
    if (event.registrationIsClosed(flagship)) {
      return sendJson(res, 410, {
        error: `registration closed on ${flagship.registrationDeadline || event.DEFAULT_REGISTRATION_DEADLINE}`,
      });
    }
    const ip = clientIp(req);
    const retryAfter = registrations.submissionRetryAfter(ip);
    if (retryAfter) {
      res.setHeader("Retry-After", retryAfter);
      return sendJson(res, 429, { error: `too many submissions — retry in ${retryAfter}s` });
    }
    registrations.recordSubmission(ip);
    let body;
    try { body = await readJsonBody(req); }
    catch (e) { return sendJson(res, e.status || 400, { error: e.msg || "bad request" }); }
    const result = registrations.validateRegistration(body);
    if (!result.ok) return sendJson(res, 400, { error: "validation failed", details: result.errors });
    let registration;
    try {
      registration = await registrations.createRegistration(result.value);
    } catch {
      return sendJson(res, 500, { error: "could not save registration" });
    }
    const notification = await notifyCaptain(registration, "received");
    return sendJson(res, 201, { ok: true, id: registration.id, emailQueued: notification.queued });
  }

  // ---- public guest registration (stored separately from competing teams) ----
  if (pathname === "/api/register-guest" && req.method === "POST") {
    let flagship = {};
    try { flagship = loadContent().flagship || {}; } catch { /* use the fixed fallback deadline */ }
    if (event.registrationIsClosed(flagship)) {
      return sendJson(res, 410, {
        error: `registration closed on ${flagship.registrationDeadline || event.DEFAULT_REGISTRATION_DEADLINE}`,
      });
    }
    const ip = clientIp(req);
    const retryAfter = registrations.submissionRetryAfter(ip);
    if (retryAfter) {
      res.setHeader("Retry-After", retryAfter);
      return sendJson(res, 429, { error: `too many submissions — retry in ${retryAfter}s` });
    }
    registrations.recordSubmission(ip);
    let body;
    try { body = await readJsonBody(req); }
    catch (e) { return sendJson(res, e.status || 400, { error: e.msg || "bad request" }); }
    const result = registrations.validateGuestRegistration(body);
    if (!result.ok) return sendJson(res, 400, { error: "validation failed", details: result.errors });
    try {
      const guest = await registrations.createGuestRegistration(result.value);
      return sendJson(res, 201, { ok: true, id: guest.id });
    } catch (error) {
      if (registrations.isDuplicateGuestError(error)) {
        return sendJson(res, 409, { error: "this email is already registered as a guest" });
      }
      return sendJson(res, 500, { error: "could not save guest registration" });
    }
  }

  // ---- login (rate-limited, no session required) ----
  if (pathname === "/api/login" && req.method === "POST") {
    if (!config) return sendJson(res, 503, { error: "admin not configured — run: node server/setup.js" });
    const ip = clientIp(req);
    const locked = auth.loginLockedFor(ip);
    if (locked) return sendJson(res, 429, { error: `too many attempts — retry in ${locked}s` });
    let body;
    try { body = await readJsonBody(req); }
    catch (e) { return sendJson(res, e.status || 400, { error: e.msg || "bad request" }); }
    const ok = typeof body.password === "string" && await auth.verifyPassword(body.password, config.passwordHash);
    if (!ok) { auth.recordLoginFail(ip); return sendJson(res, 401, { error: "invalid password" }); }
    auth.recordLoginSuccess(ip);
    const { sid, csrf } = auth.createSession(ip);
    res.setHeader("Set-Cookie", sessionCookie(req, sid, auth.SESSION_ABSOLUTE_MS / 1000));
    return sendJson(res, 200, { ok: true, csrf });
  }

  // ---- session probe ----
  if (pathname === "/api/session" && req.method === "GET") {
    const s = getAuthedSession(req);
    return sendJson(res, 200, { authenticated: !!s, configured: !!config, csrf: s ? s.csrf : null });
  }

  // ---- everything below requires a valid session ----
  const session = getAuthedSession(req);
  if (!session) return sendJson(res, 401, { error: "authentication required" });

  if (pathname === "/api/logout" && req.method === "POST") {
    if (!auth.safeEqual(req.headers["x-csrf-token"] || "", session.csrf))
      return sendJson(res, 403, { error: "bad or missing CSRF token" });
    const cookies = parseCookies(req);
    auth.destroySession(cookies.sid);
    res.setHeader("Set-Cookie", clearCookie(req));
    return sendJson(res, 200, { ok: true });
  }

  if (pathname === "/api/schema" && req.method === "GET") {
    return sendJson(res, 200, { schema: SCHEMA, sections: ADMIN_SECTIONS, order: ORDER });
  }

  if (pathname === "/api/content" && req.method === "GET") {
    try { return sendJson(res, 200, loadContent()); }
    catch { return sendJson(res, 500, { error: "could not read content" }); }
  }

  if (pathname === "/api/registrations" && req.method === "GET") {
    try { return sendJson(res, 200, { registrations: await registrations.loadRegistrations() }); }
    catch { return sendJson(res, 500, { error: "could not read registrations" }); }
  }

  if (pathname === "/api/guest-registrations" && req.method === "GET") {
    try {
      return sendJson(res, 200, { registrations: await registrations.loadGuestRegistrations() });
    } catch { return sendJson(res, 500, { error: "could not read guest registrations" }); }
  }

  if (pathname.startsWith("/api/registrations/") && req.method === "PUT") {
    if (!auth.safeEqual(req.headers["x-csrf-token"] || "", session.csrf))
      return sendJson(res, 403, { error: "bad or missing CSRF token" });
    const id = pathname.slice("/api/registrations/".length);
    let body;
    try { body = await readJsonBody(req); }
    catch (e) { return sendJson(res, e.status || 400, { error: e.msg || "bad request" }); }
    const nextStatus = String(body.status || "");
    if (!registrations.ALLOWED_STATUSES.has(nextStatus)) {
      return sendJson(res, 400, { error: "invalid registration or status" });
    }
    let current;
    try { current = await registrations.findRegistration(id); }
    catch { return sendJson(res, 500, { error: "could not read registration" }); }
    if (!current) return sendJson(res, 400, { error: "invalid registration or status" });

    let updated;
    try { updated = await registrations.updateStatus(id, nextStatus); }
    catch {
      return sendJson(res, 500, { error: "Could not update registration status." });
    }
    if (!updated) return sendJson(res, 400, { error: "invalid registration or status" });
    let notification = { queued: false, skipped: true, type: nextStatus };
    if (current.status !== nextStatus && email.DELIVERY_TYPES.has(nextStatus)) {
      notification = await notifyCaptain(updated, nextStatus);
    }
    return sendJson(res, 200, { ok: true, registration: updated, notification });
  }

  if (pathname.startsWith("/api/guest-registrations/") && req.method === "PUT") {
    if (!auth.safeEqual(req.headers["x-csrf-token"] || "", session.csrf))
      return sendJson(res, 403, { error: "bad or missing CSRF token" });
    const id = pathname.slice("/api/guest-registrations/".length);
    let body;
    try { body = await readJsonBody(req); }
    catch (e) { return sendJson(res, e.status || 400, { error: e.msg || "bad request" }); }
    const nextStatus = String(body.status || "");
    if (!registrations.ALLOWED_STATUSES.has(nextStatus)) {
      return sendJson(res, 400, { error: "invalid guest registration or status" });
    }
    let updated;
    try { updated = await registrations.updateGuestStatus(id, nextStatus); }
    catch { return sendJson(res, 500, { error: "could not update guest registration status" }); }
    if (!updated) return sendJson(res, 400, { error: "invalid guest registration or status" });
    return sendJson(res, 200, { ok: true, registration: updated });
  }

  if (pathname === "/api/content" && req.method === "PUT") {
    // CSRF: state-changing → require matching token
    if (!auth.safeEqual(req.headers["x-csrf-token"] || "", session.csrf))
      return sendJson(res, 403, { error: "bad or missing CSRF token" });
    let body;
    try { body = await readJsonBody(req); }
    catch (e) { return sendJson(res, e.status || 400, { error: e.msg || "bad request" }); }
    const result = validateContent(body);
    if (!result.ok) return sendJson(res, 400, { error: "validation failed", details: result.errors });
    try { saveContent(result.value); }
    catch (e) { return sendJson(res, 500, { error: "could not save content" }); }
    return sendJson(res, 200, { ok: true });
  }

  return sendJson(res, 404, { error: "not found" });
}

/* --------------------------------- server ------------------------------------ */
const server = http.createServer((req, res) => {
  const method = req.method || "GET";
  if (!["GET", "HEAD", "POST", "PUT", "OPTIONS"].includes(method)) {
    securityHeaders(res); return sendJson(res, 405, { error: "method not allowed" });
  }

  let pathname;
  try { pathname = decodeURIComponent(new URL(req.url, "http://localhost").pathname); }
  catch { securityHeaders(res); return sendJson(res, 400, { error: "bad url" }); }
  if (pathname.includes("\0")) { securityHeaders(res); return sendJson(res, 400, { error: "bad path" }); }

  if (method === "OPTIONS") { securityHeaders(res); res.writeHead(204); return res.end(); }

  // API
  if (pathname.startsWith("/api/")) {
    securityHeaders(res, { admin: true });
    handleApi(req, res, pathname).catch(() => sendJson(res, 500, { error: "server error" }));
    return;
  }

  // Admin UI
  const adminFile = resolveAdmin(pathname);
  if (adminFile) return sendFile(req, res, adminFile, { admin: true });

  // Public site (allowlist)
  const pubFile = resolvePublic(pathname);
  if (pubFile) return sendFile(req, res, pubFile, { admin: false });

  securityHeaders(res);
  sendJson(res, 404, { error: "not found" });
});

server.requestTimeout = 15000;
server.headersTimeout = 10000;

async function start() {
  await loadConfig();
  const storage = await registrations.initializeStorage();
  server.listen(PORT, HOST, () => {
    const mode = config ? "configured" : "NOT configured (set ADMIN_PASSWORD or run: node server/setup.js)";
    const loopback = HOST === "127.0.0.1" || HOST === "::1" || HOST === "localhost";
    if (!loopback && !FORCE_SECURE && !TRUST_PROXY) {
      console.warn(
        "\n  ⚠  SECURITY WARNING: bound to non-loopback address (" + HOST + ") without TLS awareness.\n" +
        "     The session cookie will be sent WITHOUT the Secure flag over plain HTTP, and the login\n" +
        "     rate-limit keys on the socket IP. Front this with an HTTPS reverse proxy and set\n" +
        "     SECURE_COOKIES=1 (and TRUST_PROXY=1) before exposing it to a network.\n");
    }
    console.log(`NarXploit server → http://${HOST}:${PORT}  | admin: http://${HOST}:${PORT}/admin  | ${mode}  | registrations: ${storage}`);
  });
}

start().catch((error) => {
  console.error("Could not start NarXploit server:", error.message);
  process.exit(1);
});
