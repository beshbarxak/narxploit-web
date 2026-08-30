"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const { validateRegistration, validateGuestRegistration } = require("../lib/registrations");

test("registration validation no longer requires or stores a handle", () => {
  const input = {
    teamName: "Byte Force",
    teamSize: 1,
    consent: true,
    members: [{
      fullName: "Captain One",
      email: "captain@example.com",
      phone: "+7 700 000 00 00",
      telegram: "@captain",
      organization: "Narxoz",
      country: "Kazakhstan",
      about: "Security student",
      handle: "should-not-be-stored",
    }],
  };

  const result = validateRegistration(input);
  assert.equal(result.ok, true);
  assert.equal(Object.hasOwn(result.value.members[0], "handle"), false);
});

test("guest registration accepts the dedicated guest fields", () => {
  const result = validateGuestRegistration({
    fullName: "Guest One",
    email: "GUEST@example.com",
    phone: "+7 700 111 22 33",
    telegram: "",
    organization: "Narxoz University",
    category: "Student",
    location: "Almaty, Kazakhstan",
    consent: true,
  });

  assert.equal(result.ok, true);
  assert.equal(result.value.email, "guest@example.com");
  assert.equal(result.value.telegram, "");
});

test("guest registration rejects unknown categories and missing consent", () => {
  const result = validateGuestRegistration({
    fullName: "Guest One",
    email: "guest@example.com",
    phone: "+7 700 111 22 33",
    organization: "Narxoz University",
    category: "Hacker",
    location: "Almaty, Kazakhstan",
    consent: false,
  });

  assert.equal(result.ok, false);
  assert.ok(result.errors.includes("category: invalid"));
  assert.ok(result.errors.includes("consent: required"));
});
