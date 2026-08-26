"use strict";

/* One-off/backfill sender for captain registration receipt notifications. */

const registrations = require("../lib/registrations");
const email = require("../lib/email");

const SEND = process.argv.includes("--send");

function isReservedTestAddress(address) {
  const domain = String(address || "").toLowerCase().split("@").pop();
  return domain === "example.com" || domain === "example.net" || domain === "example.org" ||
    domain.endsWith(".example.com") || domain.endsWith(".example.net") || domain.endsWith(".example.org");
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function main() {
  await registrations.initializeStorage();
  const all = await registrations.loadRegistrations();
  const candidates = all.filter((registration) => {
    const captain = registration.members && registration.members[0];
    if (!captain || isReservedTestAddress(captain.email)) return false;
    const previous = registration.lastNotification;
    return !(previous && previous.type === "received" && previous.queued === true);
  });

  const skippedTest = all.filter((registration) => {
    const captain = registration.members && registration.members[0];
    return captain && isReservedTestAddress(captain.email);
  }).length;
  const skippedSent = all.length - candidates.length - skippedTest;

  console.log(JSON.stringify({
    mode: SEND ? "send" : "dry-run",
    registrations: all.length,
    candidates: candidates.length,
    skippedTest,
    skippedAlreadySent: skippedSent,
  }));

  if (!SEND) return;

  let queued = 0;
  let failed = 0;
  for (const registration of candidates) {
    try {
      const notification = await email.sendRegistrationEmail(registration, "received");
      if (!notification.queued) throw new Error("mail delivery is disabled");
      await registrations.recordNotification(registration.id, notification);
      queued += 1;
      console.log(JSON.stringify({ registrationId: registration.id, queued: true }));
    } catch (error) {
      failed += 1;
      console.error(JSON.stringify({
        registrationId: registration.id,
        queued: false,
        error: error && error.message ? error.message : "unknown error",
      }));
    }
    await delay(1000);
  }

  console.log(JSON.stringify({ complete: true, queued, failed }));
  if (failed) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error && error.message ? error.message : error);
  process.exit(1);
});
