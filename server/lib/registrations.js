"use strict";

/* =============================================================================
   Private Narxoz CTF registration storage.
   Production uses PostgreSQL so registrations survive deploys and restarts.
   Local development can fall back to a gitignored JSON file.
   ============================================================================= */

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..", "..");
const FILE_PATH = path.join(ROOT, "data", "registrations.json");
const GUEST_FILE_PATH = path.join(ROOT, "data", "guest-registrations.json");
const MAX_REGISTRATIONS = 5000;
const MAX_GUEST_REGISTRATIONS = 5000;
const MAX_SUBMISSIONS_PER_HOUR = 8;
const ALLOWED_STATUSES = new Set(["new", "reviewing", "approved", "rejected"]);
const GUEST_CATEGORIES = new Set([
  "Student",
  "University staff",
  "Industry professional",
  "Organizer / partner",
  "Other",
]);
const attempts = new Map();
let pool = null;
let storageMode = "uninitialized";

const CREATE_TABLE_SQL = `
  CREATE TABLE IF NOT EXISTS registrations (
    id varchar(24) PRIMARY KEY,
    created_at timestamptz NOT NULL,
    updated_at timestamptz NOT NULL,
    status text NOT NULL CHECK (status IN ('new', 'reviewing', 'approved', 'rejected')),
    event text NOT NULL,
    team_name text NOT NULL,
    team_size smallint NOT NULL CHECK (team_size BETWEEN 1 AND 5),
    members jsonb NOT NULL,
    last_notification jsonb
  )
`;

const ADD_NOTIFICATION_COLUMN_SQL = `
  ALTER TABLE registrations
  ADD COLUMN IF NOT EXISTS last_notification jsonb
`;

const CREATE_INDEX_SQL = `
  CREATE INDEX IF NOT EXISTS registrations_created_at_idx
  ON registrations (created_at DESC)
`;

const CREATE_MEMBERS_VIEW_SQL = `
  CREATE OR REPLACE VIEW registration_members AS
  SELECT
    r.id AS registration_id,
    r.created_at,
    r.updated_at,
    r.status,
    r.event,
    r.team_name,
    r.team_size,
    member.member_number,
    member.data ->> 'role' AS role,
    member.data ->> 'fullName' AS full_name,
    member.data ->> 'email' AS email,
    member.data ->> 'phone' AS phone,
    member.data ->> 'telegram' AS telegram,
    member.data ->> 'organization' AS organization,
    member.data ->> 'country' AS country,
    member.data ->> 'about' AS about
  FROM registrations AS r
  CROSS JOIN LATERAL jsonb_array_elements(r.members)
    WITH ORDINALITY AS member(data, member_number)
`;

const CREATE_GUEST_TABLE_SQL = `
  CREATE TABLE IF NOT EXISTS guest_registrations (
    id varchar(24) PRIMARY KEY,
    created_at timestamptz NOT NULL,
    updated_at timestamptz NOT NULL,
    status text NOT NULL CHECK (status IN ('new', 'reviewing', 'approved', 'rejected')),
    event text NOT NULL,
    full_name text NOT NULL,
    email text NOT NULL,
    phone text NOT NULL,
    telegram text NOT NULL DEFAULT '',
    organization text NOT NULL,
    category text NOT NULL,
    location text NOT NULL
  )
`;

const CREATE_GUEST_INDEX_SQL = `
  CREATE INDEX IF NOT EXISTS guest_registrations_created_at_idx
  ON guest_registrations (created_at DESC)
`;

const CREATE_GUEST_EMAIL_INDEX_SQL = `
  CREATE UNIQUE INDEX IF NOT EXISTS guest_registrations_email_unique_idx
  ON guest_registrations ((lower(email)))
`;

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

function validateGuestRegistration(payload) {
  const errors = [];
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return { ok: false, errors: ["payload must be an object"], value: null };
  }
  if (clean(payload.website, 200)) return { ok: false, errors: ["invalid submission"], value: null };
  if (payload.consent !== true) errors.push("consent: required");

  const email = required(payload.email, 160, "email", errors).toLowerCase();
  if (email && !validEmail(email)) errors.push("email: invalid");
  const category = required(payload.category, 60, "category", errors);
  if (category && !GUEST_CATEGORIES.has(category)) errors.push("category: invalid");

  const value = {
    fullName: required(payload.fullName, 100, "fullName", errors),
    email,
    phone: required(payload.phone, 40, "phone", errors),
    telegram: clean(payload.telegram, 60),
    organization: required(payload.organization, 120, "organization", errors),
    category,
    location: required(payload.location, 120, "location", errors),
  };
  return { ok: errors.length === 0, errors, value: errors.length ? null : value };
}

function loadFileRegistrations() {
  try {
    const data = JSON.parse(fs.readFileSync(FILE_PATH, "utf8"));
    return Array.isArray(data) ? data : [];
  } catch (error) {
    if (error && error.code === "ENOENT") return [];
    throw error;
  }
}

function loadFileGuestRegistrations() {
  try {
    const data = JSON.parse(fs.readFileSync(GUEST_FILE_PATH, "utf8"));
    return Array.isArray(data) ? data : [];
  } catch (error) {
    if (error && error.code === "ENOENT") return [];
    throw error;
  }
}

function atomicFileWrite(data) {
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

function atomicGuestFileWrite(data) {
  fs.mkdirSync(path.dirname(GUEST_FILE_PATH), { recursive: true });
  const tmp = path.join(path.dirname(GUEST_FILE_PATH), `.guest-registrations.tmp-${process.pid}`);
  const fd = fs.openSync(tmp, "w", 0o600);
  try {
    fs.writeSync(fd, JSON.stringify(data, null, 2) + "\n");
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  fs.renameSync(tmp, GUEST_FILE_PATH);
  try { fs.chmodSync(GUEST_FILE_PATH, 0o600); } catch { /* best effort on non-POSIX hosts */ }
}

function createFileRegistration(value) {
  const registrations = loadFileRegistrations();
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
  atomicFileWrite(registrations);
  return registration;
}

function findFileRegistration(id) {
  if (!/^[a-f0-9]{24}$/.test(String(id))) return null;
  return loadFileRegistrations().find((item) => item.id === id) || null;
}

function updateFileStatus(id, status) {
  if (!/^[a-f0-9]{24}$/.test(String(id)) || !ALLOWED_STATUSES.has(status)) return null;
  const registrations = loadFileRegistrations();
  const registration = registrations.find((item) => item.id === id);
  if (!registration) return null;
  registration.status = status;
  registration.updatedAt = new Date().toISOString();
  atomicFileWrite(registrations);
  return registration;
}

function recordFileNotification(id, notification) {
  if (!/^[a-f0-9]{24}$/.test(String(id)) || !notification || typeof notification !== "object") return null;
  const registrations = loadFileRegistrations();
  const registration = registrations.find((item) => item.id === id);
  if (!registration) return null;
  registration.lastNotification = notification;
  atomicFileWrite(registrations);
  return registration;
}

function createFileGuestRegistration(value) {
  const guests = loadFileGuestRegistrations();
  if (guests.length >= MAX_GUEST_REGISTRATIONS) throw new Error("guest registration storage is full");
  if (guests.some((guest) => guest.email.toLowerCase() === value.email.toLowerCase())) {
    const error = new Error("guest email is already registered");
    error.code = "GUEST_EMAIL_EXISTS";
    throw error;
  }
  const now = new Date().toISOString();
  const guest = {
    id: crypto.randomBytes(12).toString("hex"),
    createdAt: now,
    updatedAt: now,
    status: "new",
    event: "Narxoz CTF 2026",
    ...value,
  };
  guests.unshift(guest);
  atomicGuestFileWrite(guests);
  return guest;
}

function updateFileGuestStatus(id, status) {
  if (!/^[a-f0-9]{24}$/.test(String(id)) || !ALLOWED_STATUSES.has(status)) return null;
  const guests = loadFileGuestRegistrations();
  const guest = guests.find((item) => item.id === id);
  if (!guest) return null;
  guest.status = status;
  guest.updatedAt = new Date().toISOString();
  atomicGuestFileWrite(guests);
  return guest;
}

function dateIso(value) {
  const date = value instanceof Date ? value : new Date(value);
  return date.toISOString();
}

function registrationFromRow(row) {
  if (!row) return null;
  const registration = {
    id: row.id,
    createdAt: dateIso(row.created_at),
    updatedAt: dateIso(row.updated_at),
    status: row.status,
    event: row.event,
    teamName: row.team_name,
    teamSize: Number(row.team_size),
    members: row.members,
  };
  if (row.last_notification) registration.lastNotification = row.last_notification;
  return registration;
}

function registrationValues(registration) {
  return [
    registration.id,
    registration.createdAt,
    registration.updatedAt,
    registration.status,
    registration.event,
    registration.teamName,
    registration.teamSize,
    JSON.stringify(registration.members),
    registration.lastNotification ? JSON.stringify(registration.lastNotification) : null,
  ];
}

function guestRegistrationFromRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    createdAt: dateIso(row.created_at),
    updatedAt: dateIso(row.updated_at),
    status: row.status,
    event: row.event,
    fullName: row.full_name,
    email: row.email,
    phone: row.phone,
    telegram: row.telegram,
    organization: row.organization,
    category: row.category,
    location: row.location,
  };
}

function guestRegistrationValues(guest) {
  return [
    guest.id,
    guest.createdAt,
    guest.updatedAt,
    guest.status,
    guest.event,
    guest.fullName,
    guest.email,
    guest.phone,
    guest.telegram,
    guest.organization,
    guest.category,
    guest.location,
  ];
}

function secureConnectionString(value) {
  return String(value).replace(
    /([?&])sslmode=(?:prefer|require|verify-ca)(?=&|$)/g,
    "$1sslmode=verify-full",
  );
}

async function insertRegistration(registration, { ignoreConflict = false } = {}) {
  const conflict = ignoreConflict ? "ON CONFLICT (id) DO NOTHING" : "";
  const result = await pool.query(`
    INSERT INTO registrations
      (id, created_at, updated_at, status, event, team_name, team_size, members, last_notification)
    SELECT $1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9::jsonb
    WHERE (SELECT count(*) FROM registrations) < $10
    ${conflict}
    RETURNING *
  `, [...registrationValues(registration), MAX_REGISTRATIONS]);
  return result.rows[0] ? registrationFromRow(result.rows[0]) : null;
}

async function insertGuestRegistration(guest, { ignoreConflict = false } = {}) {
  const conflict = ignoreConflict ? "ON CONFLICT DO NOTHING" : "";
  const result = await pool.query(`
    INSERT INTO guest_registrations
      (id, created_at, updated_at, status, event, full_name, email, phone, telegram, organization, category, location)
    SELECT $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12
    WHERE (SELECT count(*) FROM guest_registrations) < $13
    ${conflict}
    RETURNING *
  `, [...guestRegistrationValues(guest), MAX_GUEST_REGISTRATIONS]);
  return result.rows[0] ? guestRegistrationFromRow(result.rows[0]) : null;
}

async function migrateLegacyFile() {
  const legacy = loadFileRegistrations();
  for (const registration of legacy) {
    if (!registration || !/^[a-f0-9]{24}$/.test(String(registration.id))) continue;
    await insertRegistration(registration, { ignoreConflict: true });
  }
}

async function migrateLegacyGuestFile() {
  const legacy = loadFileGuestRegistrations();
  for (const guest of legacy) {
    if (!guest || !/^[a-f0-9]{24}$/.test(String(guest.id))) continue;
    await insertGuestRegistration(guest, { ignoreConflict: true });
  }
}

async function initializeStorage(options = {}) {
  if (storageMode !== "uninitialized") return storageMode;
  if (options.pool) {
    pool = options.pool;
  } else if (process.env.DATABASE_URL) {
    const { Pool } = require("pg");
    pool = new Pool({
      connectionString: secureConnectionString(process.env.DATABASE_URL),
      max: 5,
      connectionTimeoutMillis: 10000,
      idleTimeoutMillis: 30000,
    });
  }

  if (!pool) {
    if (process.env.RENDER === "true") {
      throw new Error("DATABASE_URL is required on Render; refusing ephemeral registration storage");
    }
    storageMode = "local-json";
    return storageMode;
  }

  await pool.query(CREATE_TABLE_SQL);
  await pool.query(ADD_NOTIFICATION_COLUMN_SQL);
  await pool.query(CREATE_INDEX_SQL);
  await pool.query(CREATE_MEMBERS_VIEW_SQL);
  await pool.query(CREATE_GUEST_TABLE_SQL);
  await pool.query(CREATE_GUEST_INDEX_SQL);
  await pool.query(CREATE_GUEST_EMAIL_INDEX_SQL);
  await migrateLegacyFile();
  await migrateLegacyGuestFile();
  storageMode = "postgresql";
  return storageMode;
}

async function loadRegistrations() {
  if (storageMode === "uninitialized") await initializeStorage();
  if (!pool) return loadFileRegistrations();
  const result = await pool.query("SELECT * FROM registrations ORDER BY created_at DESC");
  return result.rows.map(registrationFromRow);
}

async function createRegistration(value) {
  if (storageMode === "uninitialized") await initializeStorage();
  if (!pool) return createFileRegistration(value);
  const now = new Date().toISOString();
  const registration = {
    id: crypto.randomBytes(12).toString("hex"),
    createdAt: now,
    updatedAt: now,
    status: "new",
    event: "Narxoz CTF 2026",
    ...value,
  };
  const inserted = await insertRegistration(registration);
  if (!inserted) throw new Error("registration storage is full");
  return inserted;
}

async function loadGuestRegistrations() {
  if (storageMode === "uninitialized") await initializeStorage();
  if (!pool) return loadFileGuestRegistrations();
  const result = await pool.query("SELECT * FROM guest_registrations ORDER BY created_at DESC");
  return result.rows.map(guestRegistrationFromRow);
}

async function createGuestRegistration(value) {
  if (storageMode === "uninitialized") await initializeStorage();
  if (!pool) return createFileGuestRegistration(value);
  const now = new Date().toISOString();
  const guest = {
    id: crypto.randomBytes(12).toString("hex"),
    createdAt: now,
    updatedAt: now,
    status: "new",
    event: "Narxoz CTF 2026",
    ...value,
  };
  const inserted = await insertGuestRegistration(guest);
  if (!inserted) throw new Error("guest registration storage is full");
  return inserted;
}

async function updateGuestStatus(id, status) {
  if (!/^[a-f0-9]{24}$/.test(String(id)) || !ALLOWED_STATUSES.has(status)) return null;
  if (storageMode === "uninitialized") await initializeStorage();
  if (!pool) return updateFileGuestStatus(id, status);
  const result = await pool.query(`
    UPDATE guest_registrations
    SET status = $2,
        updated_at = now()
    WHERE id = $1
    RETURNING *
  `, [id, status]);
  return guestRegistrationFromRow(result.rows[0]);
}

function isDuplicateGuestError(error) {
  return Boolean(error && (error.code === "23505" || error.code === "GUEST_EMAIL_EXISTS"));
}

async function findRegistration(id) {
  if (!/^[a-f0-9]{24}$/.test(String(id))) return null;
  if (storageMode === "uninitialized") await initializeStorage();
  if (!pool) return findFileRegistration(id);
  const result = await pool.query("SELECT * FROM registrations WHERE id = $1", [id]);
  return registrationFromRow(result.rows[0]);
}

async function updateStatus(id, status) {
  if (!/^[a-f0-9]{24}$/.test(String(id)) || !ALLOWED_STATUSES.has(status)) return null;
  if (storageMode === "uninitialized") await initializeStorage();
  if (!pool) return updateFileStatus(id, status);
  const result = await pool.query(`
    UPDATE registrations
    SET status = $2,
        updated_at = now()
    WHERE id = $1
    RETURNING *
  `, [id, status]);
  return registrationFromRow(result.rows[0]);
}

async function recordNotification(id, notification) {
  if (!/^[a-f0-9]{24}$/.test(String(id)) || !notification || typeof notification !== "object") return null;
  if (storageMode === "uninitialized") await initializeStorage();
  if (!pool) return recordFileNotification(id, notification);
  const result = await pool.query(`
    UPDATE registrations
    SET last_notification = $2::jsonb
    WHERE id = $1
    RETURNING *
  `, [id, JSON.stringify(notification)]);
  return registrationFromRow(result.rows[0]);
}

function resetStorageForTests() {
  pool = null;
  storageMode = "uninitialized";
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
  GUEST_FILE_PATH,
  ALLOWED_STATUSES,
  GUEST_CATEGORIES,
  initializeStorage,
  validateRegistration,
  validateGuestRegistration,
  loadRegistrations,
  createRegistration,
  loadGuestRegistrations,
  createGuestRegistration,
  updateGuestStatus,
  isDuplicateGuestError,
  findRegistration,
  updateStatus,
  recordNotification,
  submissionRetryAfter,
  recordSubmission,
  registrationFromRow,
  guestRegistrationFromRow,
  secureConnectionString,
  resetStorageForTests,
};
