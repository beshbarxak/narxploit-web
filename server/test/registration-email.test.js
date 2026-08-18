"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const { validateRegistration } = require("../lib/registrations");
const { messageFor, sendRegistrationStatusEmail } = require("../lib/email");

function registration() {
  return {
    id: "0123456789abcdef01234567",
    event: "Narxoz CTF 2026",
    teamName: "Red Fox",
    members: [{
      role: "Captain",
      fullName: "Alice Example",
      email: "alice@example.com",
      phone: "+7 700 000 00 00",
      telegram: "@alice",
      organization: "Narxoz University",
      country: "Kazakhstan",
      about: "Security student",
    }],
  };
}

test("registration validation no longer requires or stores a handle", () => {
  const input = registration();
  const result = validateRegistration({
    teamName: input.teamName,
    teamSize: 1,
    consent: true,
    website: "",
    members: input.members,
  });

  assert.equal(result.ok, true);
  assert.equal(Object.hasOwn(result.value.members[0], "handle"), false);
});

test("approved email is addressed to the captain through Resend", async () => {
  let request;
  const fetchImpl = async (url, options) => {
    request = { url, options };
    return { ok: true, status: 200, json: async () => ({ id: "email_123" }) };
  };

  const result = await sendRegistrationStatusEmail(registration(), "approved", {
    env: { RESEND_API_KEY: "test-key", EMAIL_FROM: "NarXploit <ctf@example.org>" },
    fetchImpl,
  });

  const payload = JSON.parse(request.options.body);
  assert.equal(request.url, "https://api.resend.com/emails");
  assert.equal(request.options.headers.Authorization, "Bearer test-key");
  assert.equal(request.options.headers["Idempotency-Key"], "narxploit-0123456789abcdef01234567-approved");
  assert.deepEqual(payload.to, ["alice@example.com"]);
  assert.match(payload.subject, /approved/);
  assert.match(payload.text, /Red Fox/);
  assert.equal(result.sent, true);
  assert.equal(result.providerId, "email_123");
});

test("rejected email contains the registration outcome", () => {
  const message = messageFor(registration(), "rejected");
  assert.equal(message.recipient, "alice@example.com");
  assert.match(message.body, /not approved/);
});

test("terminal status email requires provider configuration", async () => {
  await assert.rejects(
    sendRegistrationStatusEmail(registration(), "approved", { env: {} }),
    /RESEND_API_KEY and EMAIL_FROM/
  );
});
