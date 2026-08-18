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

test("approved email is addressed to the captain through Brevo", async () => {
  let request;
  const fetchImpl = async (url, options) => {
    request = { url, options };
    return { ok: true, status: 201, json: async () => ({ messageId: "email_123" }) };
  };

  const result = await sendRegistrationStatusEmail(registration(), "approved", {
    env: { BREVO_API_KEY: "test-key", EMAIL_FROM: "NarXploit <ctf@example.org>" },
    fetchImpl,
  });

  const payload = JSON.parse(request.options.body);
  assert.equal(request.url, "https://api.brevo.com/v3/smtp/email");
  assert.equal(request.options.headers["api-key"], "test-key");
  assert.equal(payload.headers["Idempotency-Key"], "narxploit-0123456789abcdef01234567-approved");
  assert.deepEqual(payload.sender, { name: "NarXploit", email: "ctf@example.org" });
  assert.deepEqual(payload.to, [{ email: "alice@example.com", name: "Alice Example" }]);
  assert.match(payload.subject, /approved/);
  assert.match(payload.htmlContent, /Red Fox/);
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
    /BREVO_API_KEY and EMAIL_FROM/
  );
});
