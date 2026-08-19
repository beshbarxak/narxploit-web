"use strict";

const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const assert = require("node:assert/strict");

const auth = require("../lib/auth");
const { validateContent } = require("../lib/validate");

const ROOT = path.resolve(__dirname, "..", "..");

test("new admin password hashes use the hardened scrypt cost", async () => {
  const encoded = await auth.hashPassword("SecurityTestPassword-2026");
  const [algorithm, cost] = encoded.split("$");
  assert.equal(algorithm, "scrypt");
  assert.equal(Number(cost), 131072);
  assert.equal(await auth.verifyPassword("SecurityTestPassword-2026", encoded), true);
});

test("program links reject executable URL schemes", () => {
  const content = JSON.parse(fs.readFileSync(path.join(ROOT, "data", "content.json"), "utf8"));
  content.programs[0].link = "javascript:alert(document.domain)";
  const result = validateContent(content);
  assert.equal(result.ok, false);
  assert.equal(result.value.programs[0].link, "");
  assert.ok(result.errors.some((error) => error.startsWith("programs[0].link:")));
});

test("public renderer escapes the editable site name before using innerHTML", () => {
  const source = fs.readFileSync(path.join(ROOT, "assets", "js", "main.js"), "utf8");
  assert.match(source, /esc\(D\.site\.name\)/);
});
