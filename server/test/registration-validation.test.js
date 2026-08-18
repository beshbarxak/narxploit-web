"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const { validateRegistration } = require("../lib/registrations");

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
