"use strict";

/* Transactional registration emails through the Brevo HTTPS API. */

const API_URL = "https://api.brevo.com/v3/smtp/email";
const DELIVERY_STATUSES = new Set(["approved", "rejected"]);

function oneLine(value, max = 160) {
  return String(value == null ? "" : value).replace(/[\r\n\t]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
}

function escapeHtml(value) {
  return String(value == null ? "" : value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function messageFor(registration, status) {
  const teamName = oneLine(registration.teamName, 80) || "your team";
  const captain = registration.members && registration.members[0] ? registration.members[0] : {};
  const captainName = oneLine(captain.fullName, 100) || "Team captain";
  const eventName = oneLine(registration.event, 100) || "Narxoz CTF 2026";

  if (status === "approved") {
    return {
      recipient: oneLine(captain.email, 160).toLowerCase(),
      subject: `${eventName} — team ${teamName} approved`,
      heading: "Registration approved",
      greeting: `Hello ${captainName},`,
      body: `Your team “${teamName}” has been approved to participate in ${eventName}.`,
      closing: "We will contact you with the next steps and participant information. See you at the competition!",
    };
  }

  return {
    recipient: oneLine(captain.email, 160).toLowerCase(),
    subject: `${eventName} — registration update for team ${teamName}`,
    heading: "Registration update",
    greeting: `Hello ${captainName},`,
    body: `Unfortunately, your team “${teamName}” was not approved to participate in ${eventName}.`,
    closing: "Thank you for your interest and for taking the time to submit your application.",
  };
}

function renderHtml(message) {
  return `<!doctype html>
<html lang="en">
  <body style="margin:0;background:#0a0a0e;color:#e8e8ef;font-family:Arial,sans-serif;padding:32px 16px">
    <div style="max-width:600px;margin:0 auto;background:#15151f;border:1px solid #30303d;border-radius:12px;padding:32px">
      <div style="font-size:22px;font-weight:700;letter-spacing:.04em;margin-bottom:28px">NAR<span style="color:#e11d2a">X</span>PLOIT</div>
      <h1 style="font-size:24px;margin:0 0 22px;color:#ffffff">${escapeHtml(message.heading)}</h1>
      <p style="line-height:1.65;margin:0 0 16px">${escapeHtml(message.greeting)}</p>
      <p style="line-height:1.65;margin:0 0 16px">${escapeHtml(message.body)}</p>
      <p style="line-height:1.65;margin:0;color:#b8b8c7">${escapeHtml(message.closing)}</p>
      <div style="border-top:1px solid #30303d;margin-top:28px;padding-top:18px;color:#7e7e90;font-size:13px">NarXploit · Narxoz University</div>
    </div>
  </body>
</html>`;
}

function renderText(message) {
  return [
    "NARXPLOIT",
    "",
    message.heading,
    "",
    message.greeting,
    message.body,
    "",
    message.closing,
    "",
    "NarXploit · Narxoz University",
  ].join("\n");
}

function parseSender(value) {
  const raw = oneLine(value, 200);
  const friendly = raw.match(/^(.+?)\s*<([^<>]+)>$/);
  if (friendly) return { name: oneLine(friendly[1], 70), email: oneLine(friendly[2], 160).toLowerCase() };
  return { name: "NarXploit", email: raw.toLowerCase() };
}

async function sendRegistrationStatusEmail(registration, status, options = {}) {
  if (!DELIVERY_STATUSES.has(status)) return { sent: false, skipped: true };

  const env = options.env || process.env;
  const apiKey = env.BREVO_API_KEY;
  const from = env.EMAIL_FROM;
  if (!apiKey || !from) {
    throw new Error("Email is not configured. Set BREVO_API_KEY and EMAIL_FROM in Render.");
  }

  const message = messageFor(registration, status);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(message.recipient)) {
    throw new Error("The team captain does not have a valid email address.");
  }

  const fetchImpl = options.fetchImpl || globalThis.fetch;
  if (typeof fetchImpl !== "function") throw new Error("Email delivery is unavailable in this Node.js runtime.");

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);
  let response;
  try {
    response = await fetchImpl(API_URL, {
      method: "POST",
      headers: {
        "accept": "application/json",
        "api-key": apiKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        sender: parseSender(from),
        to: [{ email: message.recipient, name: oneLine(registration.members[0].fullName, 70) }],
        subject: message.subject,
        htmlContent: renderHtml(message),
        headers: { "Idempotency-Key": `narxploit-${registration.id}-${status}` },
        tags: ["registration-status"],
      }),
      signal: controller.signal,
    });
  } catch (error) {
    if (error && error.name === "AbortError") throw new Error("Email provider timed out. Please try again.");
    throw new Error("Could not connect to the email provider. Please try again.");
  } finally {
    clearTimeout(timeout);
  }

  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    const detail = oneLine(result.message || result.error || `HTTP ${response.status}`, 240);
    throw new Error(`Email provider rejected the message: ${detail}`);
  }

  return {
    sent: true,
    recipient: message.recipient,
    providerId: oneLine(result.messageId, 160) || null,
    sentAt: new Date().toISOString(),
  };
}

module.exports = { DELIVERY_STATUSES, messageFor, parseSender, renderText, sendRegistrationStatusEmail };
