"use strict";
/* =============================================================================
   Content persistence.
     data/content.json  -> source of truth (edited by the admin panel)
     data/content.js    -> generated `window.NARX = {...}` the public site loads
   Writes are atomic (tmp + rename) and the previous version is backed up.
   ============================================================================= */

const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..", "..");
const JSON_PATH = path.join(ROOT, "data", "content.json");
const JS_PATH = path.join(ROOT, "data", "content.js");
const BACKUP_DIR = path.join(ROOT, "data", "backups");
const MAX_BACKUPS = 15;

function loadContent() {
  const raw = fs.readFileSync(JSON_PATH, "utf8");
  return JSON.parse(raw);
}

// Escape characters that are valid in JSON but risky/invalid in a JS <script>.
function toJsLiteral(data) {
  const json = JSON.stringify(data, null, 2)
    .replace(/</g, "\\u003c")
    .replace(new RegExp("\\u2028","g"), "\\u2028")
    .replace(new RegExp("\\u2029","g"), "\\u2029");
  return (
    "/* ------------------------------------------------------------------\n" +
    "   GENERATED FILE — do not edit by hand.\n" +
    "   Edit content through the admin panel (/admin) or data/content.json.\n" +
    "   ------------------------------------------------------------------ */\n" +
    "window.NARX = " + json + ";\n"
  );
}

function atomicWrite(target, contents) {
  const dir = path.dirname(target);
  const tmp = path.join(dir, "." + path.basename(target) + ".tmp-" + process.pid);
  const fd = fs.openSync(tmp, "w", 0o644);
  try {
    fs.writeSync(fd, contents);
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  fs.renameSync(tmp, target);
}

function backupCurrent() {
  if (!fs.existsSync(JSON_PATH)) return;
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  fs.copyFileSync(JSON_PATH, path.join(BACKUP_DIR, `content-${stamp}.json`));
  // prune oldest
  const files = fs.readdirSync(BACKUP_DIR)
    .filter((f) => f.startsWith("content-") && f.endsWith(".json"))
    .sort();
  while (files.length > MAX_BACKUPS) {
    const old = files.shift();
    try { fs.unlinkSync(path.join(BACKUP_DIR, old)); } catch { /* ignore */ }
  }
}

function saveContent(data) {
  backupCurrent();
  atomicWrite(JSON_PATH, JSON.stringify(data, null, 2) + "\n");
  atomicWrite(JS_PATH, toJsLiteral(data));
}

module.exports = { loadContent, saveContent, JSON_PATH, JS_PATH };
