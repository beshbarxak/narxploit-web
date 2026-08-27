"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const event = require("../lib/event");

test("registration remains open through 30 September in Almaty", () => {
  const beforeDeadline = Date.parse("2026-09-30T23:59:59+05:00");
  assert.equal(event.registrationIsClosed({}, beforeDeadline), false);
});

test("registration closes at midnight on 1 October in Almaty", () => {
  const deadline = Date.parse("2026-10-01T00:00:00+05:00");
  assert.equal(event.registrationIsClosed({}, deadline), true);
});

test("a valid content deadline overrides the fallback", () => {
  const flagship = { registrationClosesAt: "2026-09-15T18:00:00+05:00" };
  assert.equal(event.registrationIsClosed(flagship, Date.parse("2026-09-15T17:59:59+05:00")), false);
  assert.equal(event.registrationIsClosed(flagship, Date.parse("2026-09-15T18:00:00+05:00")), true);
});
