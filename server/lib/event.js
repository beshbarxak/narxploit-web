"use strict";

const DEFAULT_REGISTRATION_DEADLINE = "30 September 2026 · 23:59 (UTC+5)";
const DEFAULT_REGISTRATION_CLOSES_AT = "2026-10-01T00:00:00+05:00";

function registrationClosesAt(flagship = {}) {
  const configured = Date.parse(String(flagship.registrationClosesAt || ""));
  if (Number.isFinite(configured)) return configured;
  return Date.parse(DEFAULT_REGISTRATION_CLOSES_AT);
}

function registrationIsClosed(flagship = {}, now = Date.now()) {
  return now >= registrationClosesAt(flagship);
}

module.exports = {
  DEFAULT_REGISTRATION_DEADLINE,
  DEFAULT_REGISTRATION_CLOSES_AT,
  registrationClosesAt,
  registrationIsClosed,
};
