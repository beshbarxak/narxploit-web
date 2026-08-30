"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const registrations = require("../lib/registrations");

test("database connection enforces full TLS certificate verification", () => {
  const input = "postgresql://user:secret@example.neon.tech/neondb?sslmode=require&channel_binding=require";
  assert.equal(
    registrations.secureConnectionString(input),
    "postgresql://user:secret@example.neon.tech/neondb?sslmode=verify-full&channel_binding=require",
  );
});

function fakePostgres() {
  const rows = [];
  const queries = [];
  const guestRows = [];
  return {
    rows,
    guestRows,
    queries,
    async query(sql, params = []) {
      const normalized = String(sql).replace(/\s+/g, " ").trim();
      queries.push(normalized);
      if (normalized.startsWith("CREATE TABLE") || normalized.startsWith("ALTER TABLE") || normalized.startsWith("CREATE INDEX") || normalized.startsWith("CREATE UNIQUE INDEX") || normalized.startsWith("CREATE OR REPLACE VIEW")) {
        return { rows: [] };
      }
      if (normalized.startsWith("INSERT INTO registrations")) {
        const row = {
          id: params[0],
          created_at: new Date(params[1]),
          updated_at: new Date(params[2]),
          status: params[3],
          event: params[4],
          team_name: params[5],
          team_size: params[6],
          members: JSON.parse(params[7]),
          last_notification: params[8] ? JSON.parse(params[8]) : null,
        };
        rows.unshift(row);
        return { rows: [row] };
      }
      if (normalized.startsWith("INSERT INTO guest_registrations")) {
        const row = {
          id: params[0],
          created_at: new Date(params[1]),
          updated_at: new Date(params[2]),
          status: params[3],
          event: params[4],
          full_name: params[5],
          email: params[6],
          phone: params[7],
          telegram: params[8],
          organization: params[9],
          category: params[10],
          location: params[11],
        };
        guestRows.unshift(row);
        return { rows: [row] };
      }
      if (normalized === "SELECT * FROM guest_registrations ORDER BY created_at DESC") {
        return { rows: [...guestRows] };
      }
      if (normalized.startsWith("UPDATE guest_registrations")) {
        const row = guestRows.find((item) => item.id === params[0]);
        if (!row) return { rows: [] };
        row.status = params[1];
        row.updated_at = new Date();
        return { rows: [row] };
      }
      if (normalized === "SELECT * FROM registrations ORDER BY created_at DESC") {
        return { rows: [...rows] };
      }
      if (normalized === "SELECT * FROM registrations WHERE id = $1") {
        return { rows: rows.filter((row) => row.id === params[0]) };
      }
      if (normalized.startsWith("UPDATE registrations")) {
        const row = rows.find((item) => item.id === params[0]);
        if (!row) return { rows: [] };
        if (normalized.includes("last_notification")) row.last_notification = JSON.parse(params[1]);
        else {
          row.status = params[1];
          row.updated_at = new Date();
        }
        return { rows: [row] };
      }
      throw new Error(`Unexpected SQL in test: ${normalized}`);
    },
  };
}

function validRegistration() {
  return {
    teamName: "Persistent Team",
    teamSize: 1,
    members: [{
      role: "Captain",
      fullName: "Test Captain",
      email: "captain@example.com",
      phone: "+7 700 000 00 00",
      telegram: "@captain",
      organization: "Narxoz",
      country: "Kazakhstan",
      about: "Testing persistent registration storage.",
    }],
  };
}

test("PostgreSQL storage keeps registrations and status changes", async (t) => {
  const database = fakePostgres();
  registrations.resetStorageForTests();
  t.after(() => registrations.resetStorageForTests());

  assert.equal(await registrations.initializeStorage({ pool: database }), "postgresql");
  assert.ok(database.queries.some((sql) => sql.startsWith("CREATE OR REPLACE VIEW registration_members")));
  const created = await registrations.createRegistration(validRegistration());
  assert.match(created.id, /^[a-f0-9]{24}$/);

  assert.equal((await registrations.loadRegistrations())[0].teamName, "Persistent Team");
  assert.equal((await registrations.findRegistration(created.id)).status, "new");

  const updated = await registrations.updateStatus(created.id, "reviewing");
  assert.equal(updated.status, "reviewing");

  const notified = await registrations.recordNotification(created.id, {
    queued: true,
    type: "received",
    recipient: "captain@example.com",
  });
  assert.equal(notified.lastNotification.type, "received");

});
test("PostgreSQL storage keeps guest registrations separately", async (t) => {
  const database = fakePostgres();
  registrations.resetStorageForTests();
  t.after(() => registrations.resetStorageForTests());

  assert.equal(await registrations.initializeStorage({ pool: database }), "postgresql");
  const guest = await registrations.createGuestRegistration({
    fullName: "Guest One",
    email: "guest@example.com",
    phone: "+7 700 111 22 33",
    telegram: "",
    organization: "Narxoz University",
    category: "Student",
    location: "Almaty, Kazakhstan",
  });

  assert.match(guest.id, /^[a-f0-9]{24}$/);
  assert.equal((await registrations.loadGuestRegistrations())[0].fullName, "Guest One");
  assert.equal((await registrations.loadRegistrations()).length, 0);

  const updated = await registrations.updateGuestStatus(guest.id, "approved");
  assert.equal(updated.status, "approved");
});

test("Render refuses to start without persistent registration storage", async (t) => {
  const oldRender = process.env.RENDER;
  const oldDatabaseUrl = process.env.DATABASE_URL;
  process.env.RENDER = "true";
  delete process.env.DATABASE_URL;
  registrations.resetStorageForTests();
  t.after(() => {
    registrations.resetStorageForTests();
    if (oldRender === undefined) delete process.env.RENDER;
    else process.env.RENDER = oldRender;
    if (oldDatabaseUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = oldDatabaseUrl;
  });

  await assert.rejects(
    registrations.initializeStorage(),
    /DATABASE_URL is required on Render/,
  );
});
