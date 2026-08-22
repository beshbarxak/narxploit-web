"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  messageFor,
  renderHtml,
  renderText,
  sendRegistrationEmail,
} = require("../lib/email");

function registration() {
  return {
    id: "0123456789abcdef01234567",
    event: "Narxoz CTF 2026",
    teamName: "Red Fox",
    teamSize: 2,
    members: [
      { role: "Captain", fullName: "Alice Example", email: "captain@example.com" },
      { role: "Member", fullName: "Bob Example", email: "member@example.com" },
    ],
  };
}

test("received email clearly distinguishes receipt from participation approval", () => {
  const message = messageFor(registration(), "received");
  const text = renderText(message);
  assert.equal(message.recipient, "captain@example.com");
  assert.match(text, /successfully received/i);
  assert.match(text, /does not confirm your participation/i);
  assert.match(text, /backgrounds and experience/i);
  assert.match(text, /Application ID: 0123456789abcdef01234567/);
});

test("approved and rejected emails contain the final decision", () => {
  assert.match(renderText(messageFor(registration(), "approved")), /participation confirmed/i);
  assert.match(renderText(messageFor(registration(), "rejected")), /unable to confirm/i);
});

test("email delivery is addressed only to the captain", async () => {
  let outgoing;
  const transport = {
    async sendMail(message) {
      outgoing = message;
      return { messageId: message.messageId, response: "250 queued" };
    },
  };
  const result = await sendRegistrationEmail(registration(), "received", {
    env: { MAIL_ENABLED: "1", EMAIL_FROM: "NarXploit <noreply@narxploit.narxoz.kz>" },
    transport,
  });

  assert.deepEqual(outgoing.to, { name: "Alice Example", address: "captain@example.com" });
  assert.doesNotMatch(JSON.stringify(outgoing.to), /member@example\.com/);
  assert.equal(result.queued, true);
  assert.equal(result.recipient, "captain@example.com");
});

test("HTML template escapes registration data", () => {
  const value = registration();
  value.teamName = '<img src=x onerror="alert(1)">';
  const html = renderHtml(messageFor(value, "approved"));
  assert.doesNotMatch(html, /<img src=x/);
  assert.match(html, /&lt;img/);
});

test("email delivery is explicitly disabled by default", async () => {
  const result = await sendRegistrationEmail(registration(), "received", { env: {} });
  assert.deepEqual(result, { queued: false, skipped: true, type: "received" });
});
