"use strict";
/* =============================================================================
   One-time admin setup — creates admin-config.json with a hashed password.

   Usage:
     node server/setup.js                 # generates a strong random password
     node server/setup.js "my password"   # use your own
     node server/setup.js --force ...      # overwrite an existing config
   The plaintext password is printed ONCE. It is never stored — only its hash.
   ============================================================================= */

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { hashPassword } = require("./lib/auth");

const CONFIG_PATH = path.resolve(__dirname, "..", "admin-config.json");

const args = process.argv.slice(2);
const force = args.includes("--force");
const provided = args.filter((a) => a !== "--force")[0];

if (fs.existsSync(CONFIG_PATH) && !force) {
  console.error("admin-config.json already exists. Re-run with --force to overwrite.");
  process.exit(1);
}

// generate a readable-but-strong password if none provided (unbiased selection)
function genPassword() {
  const alphabet = "abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let out = "";
  for (let i = 0; i < 20; i++) out += alphabet[crypto.randomInt(alphabet.length)];
  return out.slice(0, 5) + "-" + out.slice(5, 10) + "-" + out.slice(10, 15) + "-" + out.slice(15, 20);
}

if (provided && provided.length < 16) {
  console.error("Provided password too short (min 16 chars). Aborting.");
  process.exit(1);
}
const password = provided && provided.length >= 16 ? provided : genPassword();

(async () => {
const config = {
  passwordHash: await hashPassword(password),
  createdAt: new Date().toISOString(),
};

fs.writeFileSync(CONFIG_PATH, JSON.stringify(config, null, 2) + "\n", { mode: 0o600 });
try { fs.chmodSync(CONFIG_PATH, 0o600); } catch { /* ignore */ }

console.log("\n  ✅ admin-config.json created (chmod 600, gitignored)\n");
console.log("  ┌───────────────────────────────────────────────┐");
console.log("  │  Admin password (save it — shown only once):    │");
console.log("  │                                                 │");
console.log("  │    " + password + (provided ? "".padEnd(Math.max(0, 41 - password.length)) : "".padEnd(Math.max(0, 41 - password.length))) + "│");
console.log("  └───────────────────────────────────────────────┘\n");
console.log("  Start the server:  node server/server.js");
console.log("  Then open:         http://127.0.0.1:4321/admin\n");
})();
