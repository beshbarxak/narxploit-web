# NarXploit — Community Website + Admin

Website for **NarXploit**, a student cybersecurity community that started as a CTF
team and grew into a home for red team, blue team, and NarXploit Academy.

Two parts, cleanly separated:

- **Public site** — plain HTML/CSS/JS with no build step.
- **Registration + admin server** — a small Node.js server with PostgreSQL registration storage
  that accepts Narxoz CTF team applications, shows them in the protected admin panel, and lets you
  edit site content.

---

## 📁 Structure

```
website_narx/
├── index.html               ← public site
├── register.html            ← Narxoz CTF team registration page
├── data/
│   ├── content.json          ← source of truth (edited by the admin panel)
│   ├── content.js            ← GENERATED window.NARX the site loads (don't hand-edit)
│   ├── registrations.json    ← local-development fallback (PRIVATE, gitignored)
│   └── backups/              ← timestamped backups written on every save
├── assets/                   ← css / js / fonts / images (self-hosted)
├── admin/                    ← the admin panel UI (index.html, admin.js, admin.css)
├── server/
│   ├── server.js             ← the server (routing, static, API, security)
│   ├── setup.js              ← one-time password setup
│   └── lib/                  ← auth.js, validate.js, content.js, schema.js
├── admin-config.json         ← ⚠ SECRET (password hash) — gitignored, chmod 600
└── .gitignore
```

## 🖥️ Run it

**1. Set an admin password (one time):**
```bash
node server/setup.js "your-strong-password"
# or omit the argument to get a strong random one printed once:
node server/setup.js
```
This writes `admin-config.json` (only the scrypt **hash** is stored, never the password).

**2. Start the server:**
```bash
node server/server.js
```
- Public site → http://127.0.0.1:4321
- Admin panel → http://127.0.0.1:4321/admin

By default it binds to **127.0.0.1** (localhost only — not exposed to your network).

## ✏️ Editing content

Open **`/admin`**, log in, and edit any section — hero, stats, divisions, events,
members, achievements, FAQ, etc. Add / remove / reorder list items, then **Save**. On save the
server validates everything, writes `data/content.json`, and regenerates `data/content.js`, so the
public site updates immediately. A backup of the previous version is kept in `data/backups/`.

Submitted CTF teams are stored in PostgreSQL and appear under **Registrations**. Each application includes 1–5 member profiles;
you can search and filter applications, export one participant per CSV row, and move a team through
`new`, `reviewing`, `approved`, or `rejected`. PostgreSQL also exposes the `registration_members`
view for a flat, one-participant-per-row representation in database tools.

Prefer editing by hand? You can still edit `data/content.json` directly and restart — the admin
reads from it. (`data/content.js` is generated; don't edit it by hand.)

### First things to set
`site.university` (guessed as *Narxoz University · Almaty*), `links.telegram`, `meeting.room`, and
swap the sample `stats` / `members` / `achievements` for real data.

## 🌍 Deploy

- **Current production:** Ubuntu VPS behind nginx at `https://narxploit.narxoz.kz`, with Node.js,
  local PostgreSQL, HTTPS, daily backups, and a send-only Postfix/OpenDKIM mail service. Deployment
  files live in `deploy/`.
- **Full site with working registration:** host the Node server and set `DATABASE_URL` to a persistent
  PostgreSQL connection string. Never store registrations on an ephemeral filesystem.
- **Admin and registration server:** **only expose it over HTTPS.**
  See [SECURITY.md](SECURITY.md) for the required production settings (`SECURE_COOKIES=1`, `TRUST_PROXY=1`,
  reverse proxy). Never expose the admin over plain HTTP.

## 🔒 Security

The admin was security-reviewed (multi-agent audit + fixes). Highlights: scrypt password hashing,
HttpOnly/SameSite session cookies, CSRF tokens, login rate-limiting, strict allowlist static serving,
schema validation + sanitization on every write, and a strict CSP. Full write-up, the audit findings,
and production-hardening steps are in **[SECURITY.md](SECURITY.md)**.

> Change the demo password immediately: `node server/setup.js --force "your-real-password"`

## 🎨 Design notes

Near-black `#0A0A0E` + brand **Exploit Red** `#E11D2A` (the logo's X). Self-hosted fonts
(Space Grotesk / Inter / JetBrains Mono, Cyrillic included → Russian copy needs no font changes).
Respects `prefers-reduced-motion`. Tokens live at the top of `assets/css/styles.css`.

---

Built by operators, for operators. Hack authorized targets only. 🚩
