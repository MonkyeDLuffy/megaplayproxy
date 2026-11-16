import test from "node:test";
import assert from "node:assert/strict";
import { loadConfig } from "../src/config.js";
import { handlePlayer } from "../src/player.js";
import { call, FakeRewriter } from "./helpers.js";

const U = (q = "?ep=1&lang=sub") => new URL(`https://proxy.test/player/20${q}`);
const cfg = (env = {}) =>
  loadConfig({
    PLAYER_MODE: "proxy",
    FILTER_RULES_JSON: JSON.stringify({ blockHosts: ["ads.example.com"], removeSelectors: [] }),
    ...env,
  });
const html = (status = 200, type = "text/html; charset=utf-8", extra = {}) =>
  new Response("<html><head></head><body></body></html>", { status, headers: { "Content-Type": type, ...extra } });
const embed = "https://megaplay.buzz/stream/ani/20/1/sub";

test("proxy mode: fetches only the validated upstream URL with minimal headers", async () => {
  let seen;
  const res = await handlePlayer(U(), cfg(), {
    fetch: async (u, init) => ((seen = { u, init }), html(200, "text/html", { "Set-Cookie": "a=b", "X-Frame-Options": "DENY" })),
    HTMLRewriter: FakeRewriter,
    requestHeaders: new Headers({ "User-Agent": "UA/1", Cookie: "secret=1", Referer: "https://x.test", "Accept-Language": "en" }),
  });
  assert.equal(seen.u, embed);
  assert.equal(seen.init.redirect, "manual");
  assert.deepEqual(Object.keys(seen.init.headers).sort(), ["Accept", "Accept-Language", "User-Agent"]);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("X-Fake-Rewritten"), "1");
  assert.equal(res.headers.get("Set-Cookie"), null);
  assert.equal(res.headers.get("X-Frame-Options"), null);
  assert.equal(res.headers.get("Cache-Control"), "no-store");
});

test("filtering disabled (FILTER_ENABLED=false) -> plain redirect, no upstream fetch", async () => {
  let fetched = false;
  const res = await handlePlayer(U(), cfg({ FILTER_ENABLED: "false" }), { fetch: async () => ((fetched = true), html()) });
  assert.equal(res.status, 302);
  assert.equal(res.headers.get("Location"), embed);
  assert.equal(fetched, false);
});

test("direct mode (default) -> /player redirects to unfiltered embed", async () => {
  const res = await handlePlayer(U(), loadConfig({}), { fetch: async () => assert.fail("must not fetch") });
  assert.equal(res.status, 302);
});

test("fail-open: upstream 404/500/non-HTML/network error/rewriter error -> redirect", async () => {
  const cases = [
    { fetch: async () => html(404) },
    { fetch: async () => html(500) },
    { fetch: async () => html(200, "application/json") },
    { fetch: async () => { throw new TypeError("network"); } },
    { fetch: async () => html(), HTMLRewriter: undefined },
    { fetch: async () => new Response(null, { status: 302, headers: { Location: "https://evil.test" } }) },
  ];
  for (const deps of cases) {
    const res = await handlePlayer(U(), cfg(), { ...deps, HTMLRewriter: "HTMLRewriter" in deps ? deps.HTMLRewriter : FakeRewriter });
    assert.equal(res.status, 302);
    assert.equal(res.headers.get("Location"), embed);
  }
});

test("FAIL_OPEN=false -> safe 502 JSON with no upstream detail", async () => {
  const res = await handlePlayer(U(), cfg({ FAIL_OPEN: "false" }), {
    fetch: async () => { throw new Error("secret token abc"); },
    HTMLRewriter: FakeRewriter,
  });
  assert.equal(res.status, 502);
  const body = await res.text();
  assert.ok(!body.includes("secret"));
});

test("player route validates input (SSRF / injection attempts)", async () => {
  for (const [q, p] of [["?ep=1", "/player/..%2F..%2Fx"], ["?ep=abc", "/player/20"], ["", "/player/20"], ["?ep=1", "/player/%E0%A4%A"]]) {
    const res = await handlePlayer(new URL(`https://proxy.test${p}${q}`), cfg(), { fetch: async () => assert.fail("must not fetch") });
    assert.equal(res.status, 400);
  }
});

test("worker routes /player and /watch use proxy src in proxy mode", async () => {
  const env = { PLAYER_MODE: "proxy" };
  const w = await call("/watch/20?ep=1&lang=dub", { env });
  const body = await w.text();
  assert.ok(body.includes('src="/player/20?ep=1&amp;lang=dub&amp;idType=anilist"'));
  assert.match(w.headers.get("Content-Security-Policy"), /frame-src 'self'/);
  // API contract unchanged in proxy mode: embedUrl still the upstream URL
  const info = await (await call("/api/info?id=20&ep=1", { env })).json();
  assert.equal(info.embedUrl, embed);
  // /player in direct mode redirects
  const d = await call("/player/20?ep=1");
  assert.equal(d.status, 302);
});

test("a real upstream timeout signal is passed to fetch", async () => {
  let signal;
  await handlePlayer(U(), cfg(), { fetch: async (_u, init) => ((signal = init.signal), html()), HTMLRewriter: FakeRewriter });
  assert.ok(signal instanceof AbortSignal);
});
