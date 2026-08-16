# Security

The NarXploit admin server and panel were built defensively and then put through an
**adversarial multi-agent security audit** (5 lenses — auth/session, input-validation/injection,
path-traversal/static-serving, CSRF/headers, secrets/DoS — with every finding independently
verified against the real source). This document records the posture, what the audit found, and
what was fixed.

## Design posture (built in from the start)

- **Zero external dependencies.** The server uses only Node's built-in `http`, `crypto`, `fs`.
  No npm supply-chain surface.
- **Localhost by default.** Binds to `127.0.0.1` — not reachable from the network unless you
  deliberately change `HOST`.
- **Passwords** are stored only as **scrypt** hashes (`admin-config.json`, `chmod 600`, gitignored).
  Verification is constant-time (`timingSafeEqual`).
- **Sessions** are random 32-byte tokens in a server-side store with absolute (8h) + idle (2h)
  expiry. Cookies are `HttpOnly; SameSite=Strict` (`Secure` when behind TLS).
- **CSRF**: state-changing requests require a per-session CSRF token *and* `Content-Type:
  application/json` (which blocks classic HTML-form CSRF), on top of `SameSite=Strict`.
- **Rate limiting**: 6 failed logins per IP → 15-minute lockout.
- **Registration protection**: public submissions are strictly allowlisted, capped at five members,
  honeypot-checked, and rate-limited per IP. Applications are stored in a private, mode-`0600`,
  gitignored file that is only available through authenticated admin APIs.
- **Static serving is an allowlist** (`/`, `/register.html`, `/assets/*`, `/data/content.js`, `/admin/*`). Secrets and
  server internals are never served; path-traversal is blocked by resolve-then-`startsWith` checks.
- **Every write is schema-validated and sanitized** (see `server/lib/validate.js`): whitelist rebuild
  (no prototype pollution), length/array caps, control-char stripping, type/enum checks.
- **Security headers** on every response: `CSP`, `X-Content-Type-Options: nosniff`,
  `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `Cross-Origin-Opener-Policy`.

## Audit result

15 raw findings, **0 false positives that survived verification**, and **no Critical/High confirmed**.
The one Medium (a real stored-XSS vector) and all lower/defense-in-depth items were fixed or
consciously accepted. Summary:

| # | Sev | Finding | Status |
|---|-----|---------|--------|
| 1 | **Medium** | Stored XSS: `url` validator checked prefix only; public `esc()` didn't escape `'`, so a crafted URL could inject an inline event handler into a single-quoted `href`. | **Fixed** (3 layers) |
| 2/5 | Low | `scryptSync` in the login path blocked the event loop (DoS amplification). | **Fixed** — async `scrypt` |
| 4 | Low | Public CSP allowed `'unsafe-inline'` for scripts. | **Fixed** — hash-allowlisted the one inline script; dropped `unsafe-inline` from `script-src` |
| 6 | Low | Login rate-limit keyed on socket IP → shared-IP lockout behind a proxy. | **Fixed** — `TRUST_PROXY=1` opt-in uses `X-Forwarded-For` |
| 8 | Info | `url` validator accepted protocol-relative `//host` / backslash. | **Fixed** — rejected |
| 9 | Info | `date` accepted semantically invalid values (e.g. `2020-13-99`). | **Fixed** — real date round-trip |
| 11 | Info | `admin/` static served dotfiles (e.g. `/admin/.x.js`). | **Fixed** — `safeName` rejects leading dot |
| 12 | Info | Logout had no CSRF check (unlike other writes). | **Fixed** — CSRF required |
| 14 | Info | `HOST=0.0.0.0` over plain HTTP sends the cookie without `Secure`. | **Fixed** — startup warning; documented |
| 15 | Info | Password generator had a tiny modulo bias (~0.17 bit over ~116). | **Fixed** — `crypto.randomInt` |
| 3/13 | Low/Info | Session not bound to origin IP. | **Accepted** — deliberate (breaks roaming; localhost default) |
| 7 | Info | Cookie `Max-Age` (8h) > idle timeout (2h). | **Accepted** — server-side idle check is authoritative; stale cookie just yields 401 |
| 10 | Info | Static allowlist reviewed — no traversal issue. | **No action** (positive finding) |

### The stored-XSS fix (finding #1), in depth

Fixed at three independent layers so no single mistake re-opens it:
1. **Sink** — `esc()` in `assets/js/main.js` now also escapes `'` → `&#39;` (safe for single-quoted attributes).
2. **Input** — the server `url` validator rejects quotes, spaces, `<`/`>`, backticks, protocol-relative `//`, and backslashes after the scheme.
3. **Platform** — the public CSP no longer allows `'unsafe-inline'` for `script-src`, so injected inline event handlers (`onmouseover=…`) don't execute even if something slipped through.

Note: planting this required an authenticated admin session anyway, so in a single-admin setup it was
close to self-XSS; the layered fix covers the multi-editor case too.

## ⚠ Before exposing the admin to a network

The defaults are safe for local use. If you host the admin server publicly:

1. **Put it behind an HTTPS reverse proxy** (nginx/Caddy/Cloudflare). Never serve the admin over plain HTTP.
2. Start it with:
   ```bash
   SECURE_COOKIES=1 TRUST_PROXY=1 HOST=127.0.0.1 node server/server.js
   ```
   (keep it bound to localhost and let the proxy terminate TLS and forward).
3. Use a **strong, unique admin password**: `node server/setup.js --force "…"`.
4. Keep `admin-config.json` out of version control (it already is) and `chmod 600`.
5. Treat `data/registrations.json` as personal data: keep it on encrypted/persistent storage, limit
   access, back it up securely, and delete applications when they are no longer needed.

## Reporting

Found something? This is a student project — open an issue or ping the team on Telegram. Test only
against your own instance.
