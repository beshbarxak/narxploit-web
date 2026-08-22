"use strict";

/* Captain-only transactional mail through the local Postfix SMTP service. */

const nodemailer = require("nodemailer");

const DELIVERY_TYPES = new Set(["received", "approved", "rejected"]);

function oneLine(value, max = 160) {
  return String(value == null ? "" : value)
    .replace(/[\r\n\t]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

function escapeHtml(value) {
  return String(value == null ? "" : value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function messageFor(registration, type) {
  if (!DELIVERY_TYPES.has(type)) throw new Error("Unsupported email notification type.");

  const captain = registration.members && registration.members[0] ? registration.members[0] : {};
  const recipient = oneLine(captain.email, 160).toLowerCase();
  const captainName = oneLine(captain.fullName, 100) || "Team captain";
  const teamName = oneLine(registration.teamName, 80) || "your team";
  const eventName = oneLine(registration.event, 100) || "Narxoz CTF 2026";
  const applicationId = oneLine(registration.id, 24);
  const teamSize = Number(registration.teamSize) || (registration.members || []).length;

  const common = { recipient, captainName, teamName, eventName, applicationId, teamSize, type };
  if (type === "received") {
    return {
      ...common,
      subject: `${eventName} — registration received`,
      heading: "Registration received",
      paragraphs: [
        `We have successfully received the registration for your team “${teamName}”.`,
        `Please note: this email confirms that your application has been received, but it does not confirm your participation in ${eventName}.`,
        "The organizing team will review the information provided in the application, including the participants’ backgrounds and experience. Please wait for a separate email with the final decision regarding your team’s participation.",
        `Thank you for your interest in ${eventName}!`,
      ],
    };
  }

  if (type === "approved") {
    return {
      ...common,
      subject: `${eventName} — team ${teamName} approved`,
      heading: "Participation confirmed",
      paragraphs: [
        `Good news — your team “${teamName}” has been approved to participate in ${eventName}.`,
        "This email confirms your team’s participation. The organizing team will contact you with the schedule and further instructions.",
        "We look forward to seeing your team at the competition!",
      ],
    };
  }

  return {
    ...common,
    subject: `${eventName} — registration decision for team ${teamName}`,
    heading: "Registration decision",
    paragraphs: [
      `After reviewing your application, we are unable to confirm team “${teamName}” for participation in ${eventName}.`,
      "Thank you for your interest and for taking the time to submit your application.",
      "We hope to see you at future NarXploit events.",
    ],
  };
}

function renderText(message) {
  const details = message.type === "received"
    ? [
        `Team: ${message.teamName}`,
        `Team size: ${message.teamSize}`,
        `Application ID: ${message.applicationId}`,
        "",
      ]
    : [];
  return [
    "NARXPLOIT",
    "",
    message.heading,
    "",
    `Hello, ${message.captainName}!`,
    "",
    ...details,
    ...message.paragraphs.flatMap((paragraph) => [paragraph, ""]),
    "Best regards,",
    "NarXploit Team",
    "Narxoz University",
    "",
    "This is an automated message. Please do not reply.",
  ].join("\n");
}

function renderHtml(message) {
  const details = message.type === "received" ? `
        <div style="margin:20px 0;padding:16px;background:#0a0a0e;border:1px solid #30303d;border-radius:8px">
          <div style="margin:0 0 8px"><b>Team:</b> ${escapeHtml(message.teamName)}</div>
          <div style="margin:0 0 8px"><b>Team size:</b> ${escapeHtml(message.teamSize)}</div>
          <div><b>Application ID:</b> ${escapeHtml(message.applicationId)}</div>
        </div>` : "";
  const paragraphs = message.paragraphs
    .map((paragraph) => `<p style="line-height:1.65;margin:0 0 16px">${escapeHtml(paragraph)}</p>`)
    .join("");
  return `<!doctype html>
<html lang="en">
  <body style="margin:0;background:#0a0a0e;color:#e8e8ef;font-family:Arial,sans-serif;padding:32px 16px">
    <div style="max-width:600px;margin:0 auto;background:#15151f;border:1px solid #30303d;border-radius:12px;padding:32px">
      <div style="font-size:22px;font-weight:700;letter-spacing:.04em;margin-bottom:28px">NAR<span style="color:#e11d2a">X</span>PLOIT</div>
      <h1 style="font-size:24px;margin:0 0 22px;color:#ffffff">${escapeHtml(message.heading)}</h1>
      <p style="line-height:1.65;margin:0 0 16px">Hello, ${escapeHtml(message.captainName)}!</p>
      ${details}
      ${paragraphs}
      <p style="line-height:1.65;margin:24px 0 0;color:#b8b8c7">Best regards,<br>NarXploit Team<br>Narxoz University</p>
      <div style="border-top:1px solid #30303d;margin-top:28px;padding-top:18px;color:#7e7e90;font-size:13px">This is an automated message. Please do not reply.</div>
    </div>
  </body>
</html>`;
}

function smtpOptions(env) {
  const host = oneLine(env.SMTP_HOST || "127.0.0.1", 255);
  const port = Number.parseInt(env.SMTP_PORT || "25", 10);
  if (!host || !Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("Invalid SMTP_HOST or SMTP_PORT configuration.");
  }
  const options = {
    host,
    port,
    secure: env.SMTP_SECURE === "1",
    connectionTimeout: 5000,
    greetingTimeout: 5000,
    socketTimeout: 10000,
  };
  if ((host === "127.0.0.1" || host === "::1" || host === "localhost") && port === 25) {
    options.ignoreTLS = true;
  }
  if (env.SMTP_USER && env.SMTP_PASSWORD) {
    options.auth = { user: env.SMTP_USER, pass: env.SMTP_PASSWORD };
  }
  return options;
}

async function sendRegistrationEmail(registration, type, options = {}) {
  const env = options.env || process.env;
  if (env.MAIL_ENABLED !== "1") return { queued: false, skipped: true, type };

  const from = oneLine(env.EMAIL_FROM, 200);
  if (!from) throw new Error("EMAIL_FROM is required when MAIL_ENABLED=1.");

  const message = messageFor(registration, type);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(message.recipient)) {
    throw new Error("The team captain does not have a valid email address.");
  }

  const transport = options.transport || nodemailer.createTransport(smtpOptions(env));
  const info = await transport.sendMail({
    from,
    to: { name: message.captainName, address: message.recipient },
    subject: message.subject,
    text: renderText(message),
    html: renderHtml(message),
    messageId: `<narxploit-${registration.id}-${type}@narxploit.narxoz.kz>`,
    headers: {
      "Auto-Submitted": "auto-generated",
      "X-NarXploit-Notification": type,
    },
  });

  return {
    queued: true,
    type,
    recipient: message.recipient,
    messageId: oneLine(info && info.messageId, 200) || null,
    response: oneLine(info && info.response, 240) || null,
    queuedAt: new Date().toISOString(),
  };
}

module.exports = {
  DELIVERY_TYPES,
  messageFor,
  renderHtml,
  renderText,
  smtpOptions,
  sendRegistrationEmail,
};
