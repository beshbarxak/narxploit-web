# Hosting NarXploit

The project has two parts, and they host differently:

- **Public site** — pure static files. Free, trivial, no server. **Host this.**
- **Admin panel** — a small Node server for editing content. **Run it on your laptop**, not on the web
  (unless you really need remote editing — see Option C).

> **Recommended:** host the static site for free (Option A or B) and run the admin locally.
> This is free, has nothing to attack, and matches how the project is built.

> **Narxoz CTF registration requires Option C.** GitHub Pages, Cloudflare Pages, and a static Netlify
> deployment cannot process the form or store applications. Use the Node server with a persistent
> disk and HTTPS when registrations are open.

---

## What actually needs to be served

Only the static files:
```
index.html
register.html
assets/**        (css, js, fonts, images)
data/content.js  (the content the site reads)
.nojekyll
```
`server/`, `admin/`, and `admin-config.json` are **not** part of the public site — never upload them
to a static host (they're the local editor and its secret).

---

## Option A — GitHub Pages (free)

1. **Create a GitHub repo** (e.g. `narxploit-site`).
2. In the project folder, push it:
   ```bash
   cd /home/beshbarxak/website_narx
   git init
   git add .
   git commit -m "NarXploit site"
   git branch -M main
   git remote add origin https://github.com/<you>/narxploit-site.git
   git push -u origin main
   ```
   `.gitignore` already keeps `admin-config.json` and backups out of the repo.
3. On GitHub: **Settings → Pages → Build and deployment → Source: Deploy from a branch**,
   pick `main` / `/ (root)`, Save.
4. Wait ~1 min. Your site is live at `https://<you>.github.io/narxploit-site/`.

**To update content later:** run the admin locally (below), Save, then commit & push the `data/` folder:
```bash
git add data/ && git commit -m "update content" && git push
```
GitHub Pages redeploys automatically.

## Option B — Cloudflare Pages / Netlify (free, custom domain-friendly)

Even simpler and faster than Pages, with easy custom domains and HTTPS:

- **Cloudflare Pages:** connect the GitHub repo → **Build command: (leave empty)** →
  **Build output directory: `/`** → Deploy.
- **Netlify:** "Add new site" → import the repo → **no build command**, **publish directory: `.`** → Deploy.
  (Or just drag-and-drop the whole folder onto app.netlify.com/drop.)

Both give you `https://your-site.pages.dev` / `.netlify.app` and let you attach a custom domain.

## Editing content (with any static host)

The admin runs **locally**; you publish the files it generates.

```bash
cd /home/beshbarxak/website_narx
node server/setup.js            # first time only — sets an admin password
node server/server.js           # then open http://127.0.0.1:4321/admin
```
Edit sections → **Save** (this updates `data/content.json` and `data/content.js`) →
commit & push `data/` (Option A) or let your host redeploy. Done.

---

## Option C — Host the admin too (only if you need web-based editing)

Only do this if multiple people must edit from a browser without cloning the repo. It needs a
**Node host**, **PostgreSQL**, and **HTTPS**. Good fits: Render, Railway, Fly.io, or a small VPS.

Requirements:
1. Set **`DATABASE_URL`** to a PostgreSQL connection string. Team registrations are stored there;
   Render refuses to start without it rather than silently saving personal data to an ephemeral disk.
   A persistent disk is still required if site content will be edited through the hosted admin panel,
   because `data/content.json` and its backups remain file-based.
2. **HTTPS** in front (the platform's built-in TLS, or a reverse proxy like Caddy/nginx).
3. Start it with:
   ```bash
   SECURE_COOKIES=1 TRUST_PROXY=1 HOST=0.0.0.0 node server/server.js
   ```
   - `HOST=0.0.0.0` so the platform can route to it,
   - `SECURE_COOKIES=1` so the session cookie gets the `Secure` flag,
   - `TRUST_PROXY=1` so login rate-limiting sees real client IPs and HTTPS is detected.
   - `PORT` is read from the environment automatically (platforms set it).
4. Set `ADMIN_PASSWORD` as a host secret, or run `node server/setup.js --force "a-strong-password"`
   on a server with a persistent disk. Keep `admin-config.json` off git (it already is).
5. To email the team captain when a registration is approved or rejected, add `BREVO_API_KEY` and
   `EMAIL_FROM` (for example, `NarXploit <your-verified-address@gmail.com>`) to the service environment.
   The individual sender address must be verified in Brevo. A terminal status is not saved if delivery fails.

⚠ **Never expose the admin over plain HTTP.** See [SECURITY.md](SECURITY.md) for the full rationale.
For a student club, Option A/B + local admin is almost always the better choice.

---

## Custom domain (quick notes)

- **Pages/Cloudflare/Netlify:** add your domain in the dashboard and point a `CNAME` (or Cloudflare's
  automatic DNS) at the provided target. HTTPS is issued automatically.
- Paths in the site are relative, so it works at a domain root *or* in a `/subpath/` — no changes needed.
