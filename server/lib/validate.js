"use strict";
/* =============================================================================
   Recursive, whitelist-based validation & sanitization.
   The output is REBUILT from scratch following the schema, so:
     - unknown keys are dropped (no junk, no __proto__ / prototype pollution),
     - every string is length-capped and control-char stripped,
     - every array is length-capped,
     - types are coerced/checked.
   Never mutates the input.
   ============================================================================= */

const { SCHEMA } = require("./schema");

const DANGEROUS = new Set(["__proto__", "prototype", "constructor"]);
const MAX_ERRORS = 50;

// control chars to strip (keep \t \n \r), plus line/para separators to normalize
const CTRL = new RegExp("[\\x00-\\x08\\x0B\\x0C\\x0E-\\x1F\\x7F]", "g");
const SEP = new RegExp("[\\u2028\\u2029]", "g");

function isPlainObject(v) {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}

function cleanString(s, max) {
  s = String(s).replace(CTRL, "").replace(SEP, " ");
  if (s.length > max) s = s.slice(0, max);
  return s;
}

function validateScalar(field, value, path, errors) {
  const t = field.type;
  const req = !!field.required;

  if (value === undefined || value === null) {
    if (req) errors.push(`${path}: required`);
    if (t === "number") return field.min != null ? field.min : 0;
    if (t === "bool") return false;
    if (t === "tags") return [];
    if (t === "select") return (field.options && field.options[0]) || "";
    return "";
  }

  switch (t) {
    case "text":
    case "textarea": {
      const out = cleanString(value, field.max || 500);
      if (req && !out.trim()) errors.push(`${path}: required`);
      return out;
    }
    case "email": {
      let out = cleanString(value, field.max || 160).trim();
      if (out && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(out)) {
        errors.push(`${path}: not a valid email`);
        out = "";
      }
      return out;
    }
    case "url": {
      let out = cleanString(value, field.max || 400).trim();
      if (out) {
        if (/^\/\//.test(out) || /^\\/.test(out)) {
          // protocol-relative //host or backslash tricks → off-site / scheme bypass
          errors.push(`${path}: protocol-relative or backslash URLs are not allowed`);
          out = "";
        } else if (!/^(https?:\/\/|mailto:|tel:|\/|#)/i.test(out)) {
          // allow only safe prefixes; reject javascript:, data:, vbscript: etc.
          errors.push(`${path}: url must start with http(s)://, mailto:, tel:, /, or #`);
          out = "";
        } else if (/["'<>`\s\\]/.test(out)) {
          // quotes/angle-brackets/whitespace enable attribute-injection at HTML sinks
          errors.push(`${path}: url contains disallowed characters (quotes, spaces, < >)`);
          out = "";
        }
      }
      return out;
    }
    case "number": {
      let n = typeof value === "number" ? value : parseFloat(value);
      if (!Number.isFinite(n)) { if (req) errors.push(`${path}: not a number`); n = 0; }
      n = Math.round(n);
      if (field.min != null && n < field.min) n = field.min;
      if (field.max != null && n > field.max) n = field.max;
      return n;
    }
    case "bool":
      return value === true || value === "true" || value === 1;
    case "date": {
      let out = cleanString(value, 10).trim();
      if (out) {
        const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(out);
        const d = m ? new Date(out + "T00:00:00Z") : null;
        const valid = d && !isNaN(d.getTime()) &&
          d.getUTCFullYear() === +m[1] && d.getUTCMonth() + 1 === +m[2] && d.getUTCDate() === +m[3];
        if (!valid) { errors.push(`${path}: date must be a valid YYYY-MM-DD`); out = ""; }
      }
      return out;
    }
    case "select": {
      const opts = field.options || [];
      const out = cleanString(value, 60);
      if (!opts.includes(out)) {
        errors.push(`${path}: must be one of ${opts.join(", ")}`);
        return opts[0] || "";
      }
      return out;
    }
    case "tags": {
      if (!Array.isArray(value)) { errors.push(`${path}: tags must be a list`); return []; }
      const max = field.max || 12, itemMax = field.itemMax || 40;
      const out = [];
      for (const raw of value) {
        if (out.length >= max) break;
        const s = cleanString(raw, itemMax).trim();
        if (s) out.push(s);
      }
      return out;
    }
    default:
      errors.push(`${path}: unknown field type ${t}`);
      return "";
  }
}

function isContainer(node) {
  return node && typeof node.kind === "string";
}

function validateNode(node, value, path, errors) {
  if (errors.length > MAX_ERRORS) return null;

  if (!isContainer(node)) {
    return validateScalar(node, value, path, errors);
  }

  if (node.kind === "scalar") {
    return validateScalar(node.field, value, path, errors);
  }

  if (node.kind === "object") {
    const src = isPlainObject(value) ? value : {};
    const out = {};
    for (const key of Object.keys(node.fields)) {
      if (DANGEROUS.has(key)) continue;
      out[key] = validateNode(node.fields[key], src[key], `${path}.${key}`, errors);
    }
    return out;
  }

  if (node.kind === "list") {
    if (!Array.isArray(value)) {
      if (value !== undefined && value !== null) errors.push(`${path}: must be a list`);
      return [];
    }
    const max = node.max || 500;
    if (value.length > max) errors.push(`${path}: too many items (max ${max})`);
    const out = [];
    for (let i = 0; i < value.length && i < max; i++) {
      out.push(validateNode({ kind: "object", fields: node.item }, value[i], `${path}[${i}]`, errors));
    }
    return out;
  }

  errors.push(`${path}: unknown container kind ${node.kind}`);
  return null;
}

function validateContent(payload) {
  const errors = [];
  if (!isPlainObject(payload)) {
    return { ok: false, errors: ["payload must be an object"], value: null };
  }
  const out = {};
  for (const key of Object.keys(SCHEMA)) {
    if (DANGEROUS.has(key)) continue;
    out[key] = validateNode(SCHEMA[key], payload[key], key, errors);
  }
  return { ok: errors.length === 0, errors, value: out };
}

module.exports = { validateContent, validateNode };
