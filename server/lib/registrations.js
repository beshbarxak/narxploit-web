"use strict";

/* =============================================================================
   Private Narxoz CTF registration storage.
   The file is never exposed by the static server and is gitignored because it
   contains personal data. All public input is rebuilt from a strict allowlist.
   ============================================================================= */

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..", "..");
const FILE_PATH = path.join(ROOT, "data", "registrations.json");
const MAX_REGISTRATIONS = 5000;
const MAX_SUBMISSIONS_PER_HOUR = 8;
const ALLOWED_STATUSES = new Set(["new", "reviewing", "approved", "rejected"]);
const attempts = new Map();

const CTRL = new RegExp("[\\x00-\\x08\\x0B\\x0C\\x0E-\\x1F\\x7F]", "g");

function clean(value, max) {
  return String(value == null ? "" : value).replace(CTRL, "").trim().slice(0, max);
}

function required(value, max, label, errors) {
  const out = clean(value, max);
  if (!out) errors.push(`${label}: required`);
  return out;
}

function validEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function validateRegistration(payload) {
  const errors = [];
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return { ok: false, errors: ["payload must be an object"], value: null };
  }

  // Honeypot used by the public form. Humans never see or fill this field.
  if (clean(payload.website, 200)) return { ok: false, errors: ["invalid submission"], value: null };

  const teamName = required(payload.teamName, 80, "teamName", errors);
  const membersIn = Array.isArray(payload.members) ? payload.members : [];
  const teamSize = Number.isInteger(payload.teamSize) ? payload.teamSize : Number(payload.teamSize);
  if (!Number.isInteger(teamSize) || teamSize < 1 || teamSize > 5) errors.push("teamSize: must be between 1 and 5");
  if (membersIn.length !== teamSize) errors.push("members: count must match teamSize");
  if (membersIn.length < 1 || membersIn.length > 5) errors.push("members: must contain 1 to 5 people");
  if (payload.consent !== true) errors.push("consent: required");

  const members = membersIn.slice(0, 5).map((raw, index) => {
    const source = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
    const prefix = `members[${index}]`;
    const email = required(source.email, 160, `${prefix}.email`, errors).toLowerCase();
    if (email && !validEmail(email)) errors.push(`${prefix}.email: invalid`);
    return {
      role: index === 0 ? "Captain" : "Member",
      fullName: required(source.fullName, 100, `${prefix}.fullName`, errors),
      email,
      phone: required(source.phone, 40, `${prefix}.phone`, errors),
      telegram: required(source.telegram, 60, `${prefix}.telegram`, errors),
      organization: required(source.organization, 120, `${prefix}.organization`, errors),
      country: required(source.country, 80, `${prefix}.country`, errors),
      about: required(source.about, 600, `${prefix}.about`, errors),
    };
  });

  return {
    ok: errors.length === 0,
    errors,
    value: errors.length ? null : { teamName, teamSize, members },
  };
}

function loadRegistrations() {
  try {
    const data = JSON.parse(fs.readFileSync(FILE_PATH, "utf8"));
    return Array.isArray(data) ? data : [];
  } catch (error) {
    if (error && error.code === "ENOENT") return [];
    throw error;
  }
}

function atomicWrite(data) {
  fs.mkdirSync(path.dirname(FILE_PATH), { recursive: true });
  const tmp = path.join(path.dirname(FILE_PATH), `.registrations.tmp-${process.pid}`);
  const fd = fs.openSync(tmp, "w", 0o600);
  try {
    fs.writeSync(fd, JSON.stringify(data, null, 2) + "\n");
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  fs.renameSync(tmp, FILE_PATH);
  try { fs.chmodSync(FILE_PATH, 0o600); } catch { /* best effort on non-POSIX hosts */ }
}

function createRegistration(value) {
  const registrations = loadRegistrations();
  if (registrations.length >= MAX_REGISTRATIONS) throw new Error("registration storage is full");
  const now = new Date().toISOString();
  const registration = {
    id: crypto.randomBytes(12).toString("hex"),
    createdAt: now,
    updatedAt: now,
    status: "new",
    event: "Narxoz CTF 2026",
    ...value,
  };
  registrations.unshift(registration);
  atomicWrite(registrations);
  return registration;
}

function findRegistration(id) {
  if (!/^[a-f0-9]{24}$/.test(String(id))) return null;
  return loadRegistrations().find((item) => item.id === id) || null;
}

function updateStatus(id, status, notification) {
  if (!/^[a-f0-9]{24}$/.test(String(id)) || !ALLOWED_STATUSES.has(status)) return null;
  const registrations = loadRegistrations();
  const registration = registrations.find((item) => item.id === id);
  if (!registration) return null;
  registration.status = status;
  registration.updatedAt = new Date().toISOString();
  if (notification && notification.sent) registration.lastNotification = notification;
  atomicWrite(registrations);
  return registration;
}

function submissionRetryAfter(ip) {
  const now = Date.now();
  const cutoff = now - 60 * 60 * 1000;
  const recent = (attempts.get(ip) || []).filter((time) => time > cutoff);
  if (recent.length) attempts.set(ip, recent);
  else attempts.delete(ip);
  if (recent.length < MAX_SUBMISSIONS_PER_HOUR) return 0;
  return Math.max(1, Math.ceil((recent[0] + 60 * 60 * 1000 - now) / 1000));
}

function recordSubmission(ip) {
  const recent = attempts.get(ip) || [];
  recent.push(Date.now());
  attempts.set(ip, recent);
}

module.exports = {
  FILE_PATH,
  ALLOWED_STATUSES,
  validateRegistration,
  loadRegistrations,
  createRegistration,
  findRegistration,
  updateStatus,
  submissionRetryAfter,
  recordSubmission,
};
