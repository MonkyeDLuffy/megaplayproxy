// Configuration loader. Reads Worker env vars (wrangler.jsonc "vars" or secrets),
// validates them, and never throws: bad values fall back to safe defaults and are
// reported in `warnings` (visible only via /api/debug when DEBUG=true).

import { UPSTREAM_HOST } from "./urls.js";

// Hosts the filter is never allowed to block (essential player/media origin).
export const PROTECTED_HOSTS = [UPSTREAM_HOST];

const HOST_RULE_RE = /^(\*\.)?[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/;
const CSP_TOKENS_RE = /^[A-Za-z0-9:/.*'_\- ]+$/;
const MAX_RULES = 100;
const MAX_SELECTOR_LEN = 200;

function parseBool(value, fallback) {
  if (value === undefined || value === null || value === "") return fallback;
  const v = String(value).trim().toLowerCase();
  if (["1", "true", "yes", "on"].includes(v)) return true;
  if (["0", "false", "no", "off"].includes(v)) return false;
  return fallback;
}

/** Host rule matching: exact host, or "*.example.com" suffix match. */
export function hostMatchesRule(host, rule) {
  host = host.toLowerCase();
  if (rule.startsWith("*.")) {
    const suffix = rule.slice(1); // ".example.com"
    return host.endsWith(suffix) && host.length > suffix.length;
  }
  return host === rule;
}

export function isProtectedHost(host) {
  return PROTECTED_HOSTS.some((p) => host === p || host.endsWith("." + p));
}

function parseRules(raw, warnings) {
  const empty = { blockHosts: [], removeSelectors: [] };
  if (!raw) return empty;

  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    warnings.push("FILTER_RULES_JSON is not valid JSON; using no rules.");
    return empty;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    warnings.push("FILTER_RULES_JSON must be an object; using no rules.");
    return empty;
  }

  const blockHosts = [];
  for (const entry of (Array.isArray(parsed.blockHosts) ? parsed.blockHosts : []).slice(0, MAX_RULES)) {
    const rule = typeof entry === "string" ? entry.trim().toLowerCase() : "";
    if (!HOST_RULE_RE.test(rule)) {
      warnings.push(`Ignored invalid blockHosts entry: ${JSON.stringify(entry)}`);
      continue;
    }
    // Reject any rule that would match the protected upstream host.
    const probe = rule.startsWith("*.") ? rule.slice(2) : rule;
    if (PROTECTED_HOSTS.some((p) => hostMatchesRule(p, rule) || p === probe)) {
      warnings.push(`Ignored blockHosts entry that would match protected host: ${rule}`);
      continue;
    }
    blockHosts.push(rule);
  }

  const removeSelectors = [];
  for (const entry of (Array.isArray(parsed.removeSelectors) ? parsed.removeSelectors : []).slice(0, MAX_RULES)) {
    const sel = typeof entry === "string" ? entry.trim() : "";
    if (!sel || sel.length > MAX_SELECTOR_LEN || /[{}<>\r\n]/.test(sel)) {
      warnings.push(`Ignored invalid removeSelectors entry: ${JSON.stringify(entry)}`);
      continue;
    }
    removeSelectors.push(sel);
  }

  return { blockHosts, removeSelectors };
}

function parseCspTokens(value, fallback, name, warnings) {
  if (!value) return fallback;
  const v = String(value).trim();
  if (!CSP_TOKENS_RE.test(v)) {
    warnings.push(`${name} contains invalid characters; using default.`);
    return fallback;
  }
  return v;
}

export function loadConfig(env = {}) {
  const warnings = [];

  const playerModeRaw = String(env.PLAYER_MODE || "direct").toLowerCase();
  let playerMode = playerModeRaw === "proxy" ? "proxy" : "direct";
  if (!["direct", "proxy"].includes(playerModeRaw)) {
    warnings.push('PLAYER_MODE must be "direct" or "proxy"; using "direct".');
    playerMode = "direct";
  }

  let timeout = Number.parseInt(env.UPSTREAM_TIMEOUT_MS ?? "8000", 10);
  if (!Number.isFinite(timeout) || timeout < 500 || timeout > 30000) timeout = 8000;

  const corsOrigins =
    !env.CORS_ORIGINS || String(env.CORS_ORIGINS).trim() === "*"
      ? ["*"]
      : String(env.CORS_ORIGINS)
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean);

  return {
    enabled: parseBool(env.FILTER_ENABLED, true),
    blockKnownAdRequests: parseBool(env.FILTER_BLOCK_KNOWN_AD_REQUESTS, true),
    filterHTML: parseBool(env.FILTER_HTML, true),
    debug: parseBool(env.DEBUG, false),
    failOpen: parseBool(env.FAIL_OPEN, true),
    playerMode,
    upstreamTimeoutMs: timeout,
    corsOrigins,
    frameAncestors: parseCspTokens(env.FRAME_ANCESTORS, "*", "FRAME_ANCESTORS", warnings),
    frameSrc: parseCspTokens(env.FRAME_SRC, "https:", "FRAME_SRC", warnings),
    rules: parseRules(env.FILTER_RULES_JSON, warnings),
    warnings,
  };
}
