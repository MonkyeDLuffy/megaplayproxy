import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { summarize, maskPath, classify } from "../scripts/har-summary.mjs";

// Static guard: Worker sources must not depend on Node-only server APIs.
// (This does NOT replace `wrangler dev` / `wrangler deploy --dry-run`; see README.)
const files = ["server.js", ...readdirSync("src").map((f) => `src/${f}`)];
const FORBIDDEN = [/\brequire\s*\(/, /from\s+["']node:/, /from\s+["'](express|cors|fs|path|http|https)["']/, /\bprocess\./, /\bBuffer\b/, /__dirname/, /\.listen\s*\(/];

test("Worker sources use no Node-only server APIs", () => {
  for (const f of files) {
    const src = readFileSync(f, "utf8");
    for (const re of FORBIDDEN) assert.ok(!re.test(src), `${f} matches ${re}`);
  }
});

test("Worker has a default export with fetch()", async () => {
  const mod = await import("../server.js");
  assert.equal(typeof mod.default.fetch, "function");
});

test("wrangler.jsonc points at server.js and has no stale nodejs_compat / express", () => {
  const w = readFileSync("wrangler.jsonc", "utf8");
  assert.match(w, /"main":\s*"server\.js"/);
  assert.ok(!w.includes("nodejs_compat"));
  const pkg = JSON.parse(readFileSync("package.json", "utf8"));
  assert.ok(!pkg.dependencies);
});

test("har-summary masks tokens and does not classify ads", () => {
  assert.equal(maskPath("/a/0123456789abcdef0123/x.m3u8"), "/a/<masked>/x.m3u8");
  const har = { log: { entries: [
    { request: { url: "https://cdn.example.com/v/seg1.ts?token=SECRET" }, response: { content: { mimeType: "video/mp2t" } } },
    { request: { url: "https://x.example.org/a.js" }, response: { content: { mimeType: "application/javascript" } } },
  ] } };
  const out = summarize(har);
  assert.equal(out.get("cdn.example.com").kinds.media, 1);
  assert.ok(!JSON.stringify([...out]).includes("SECRET"));
  assert.equal(classify(har.log.entries[1]), "script");
});
