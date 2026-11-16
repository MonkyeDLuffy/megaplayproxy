import test from "node:test";
import assert from "node:assert/strict";
import { call } from "./helpers.js";

test("GET / returns status + examples", async () => {
  const r = await call("/");
  assert.equal(r.status, 200);
  const j = await r.json();
  assert.equal(j.status, "ok");
  assert.ok(j.examples.anilist.includes("/watch/189046"));
});

test("/api/info keeps the original response contract", async () => {
  const r = await call("/api/info?id=20&ep=1&lang=sub&idType=anilist");
  assert.equal(r.status, 200);
  const j = await r.json();
  assert.deepEqual(Object.keys(j).sort(), [
    "embedUrl", "episode", "fullWatchUrl", "id", "idType", "lang", "playerType", "provider", "watchUrl",
  ]);
  assert.equal(j.embedUrl, "https://megaplay.buzz/stream/ani/20/1/sub");
  assert.equal(j.watchUrl, "/watch/20?ep=1&lang=sub&idType=anilist");
  assert.equal(j.fullWatchUrl, "https://proxy.test/watch/20?ep=1&lang=sub&idType=anilist");
  assert.equal(j.episode, 1);
  assert.equal(j.id, "20");
});

test("URL generation: anilist vs mal, sub vs dub", async () => {
  const mal = await (await call("/api/info?id=54857&ep=3&lang=dub&idType=mal")).json();
  assert.equal(mal.embedUrl, "https://megaplay.buzz/stream/mal/54857/3/dub");
  assert.equal(mal.idType, "mal");
  const ani = await (await call("/api/info?id=54857&ep=3&lang=dub")).json();
  assert.equal(ani.embedUrl, "https://megaplay.buzz/stream/ani/54857/3/dub");
});

test("unknown lang / idType coerce to sub / anilist (original behavior)", async () => {
  const j = await (await call("/api/info?id=1&ep=2&lang=evil&idType=x")).json();
  assert.equal(j.lang, "sub");
  assert.equal(j.idType, "anilist");
  assert.equal(j.embedUrl, "https://megaplay.buzz/stream/ani/1/2/sub");
});

test("anilistId / malId aliases still work", async () => {
  assert.equal((await (await call("/api/info?anilistId=5&ep=1")).json()).id, "5");
  assert.equal((await (await call("/api/info?malId=6&ep=1&idType=mal")).json()).id, "6");
});

test("/api/both returns sub and dub", async () => {
  const j = await (await call("/api/both?id=20&ep=2&idType=mal")).json();
  assert.equal(j.sub.embedUrl, "https://megaplay.buzz/stream/mal/20/2/sub");
  assert.equal(j.dub.embedUrl, "https://megaplay.buzz/stream/mal/20/2/dub");
  assert.equal(j.dub.watchUrl, "/watch/20?ep=2&lang=dub&idType=mal");
});

test("input validation rejects bad ids / episodes", async () => {
  for (const q of [
    "/api/info?ep=1",
    "/api/info?id=1",
    "/api/info?id=abc&ep=1",
    "/api/info?id=1&ep=../../x",
    "/api/info?id=1%2F..%2F..&ep=1",
    "/api/info?id=12345678901&ep=1",
    "/api/both?id=1&ep=x",
    "/api/stream?id=1&ep=%0d%0aX:1",
  ]) {
    const r = await call(q);
    assert.equal(r.status, 400, q);
    assert.ok((await r.json()).error);
  }
});

test("missing-param messages match the original wording", async () => {
  assert.equal((await (await call("/api/info?ep=1")).json()).error, "Missing id");
  assert.equal((await (await call("/api/info?id=1")).json()).error, "Missing episode number");
});

test("/api/stream redirects 302 to the embed URL", async () => {
  const r = await call("/api/stream?id=189046&ep=1&lang=dub&idType=anilist");
  assert.equal(r.status, 302);
  assert.equal(r.headers.get("Location"), "https://megaplay.buzz/stream/ani/189046/1/dub");
});

test("/watch default (direct) iframe points to megaplay, no sandbox attribute", async () => {
  const r = await call("/watch/189046?ep=1&lang=sub&idType=anilist");
  assert.equal(r.status, 200);
  const html = await r.text();
  assert.ok(html.includes('src="https://megaplay.buzz/stream/ani/189046/1/sub"'));
  assert.ok(!/sandbox/i.test(html));
  assert.ok(html.includes("allow=\"autoplay; encrypted-media; fullscreen; picture-in-picture\""));
});

test("/watch sends security headers", async () => {
  const r = await call("/watch/20?ep=1");
  const csp = r.headers.get("Content-Security-Policy");
  assert.match(csp, /default-src 'none'/);
  assert.match(csp, /frame-src https:/);
  assert.match(csp, /frame-ancestors \*/);
  assert.equal(r.headers.get("X-Content-Type-Options"), "nosniff");
});

test("/watch validation errors are plain text 400", async () => {
  const a = await call("/watch/20");
  assert.equal(a.status, 400);
  assert.equal(await a.text(), "Missing episode number");
  const b = await call("/watch/abc?ep=1");
  assert.equal(b.status, 400);
  const c = await call("/watch/%E0%A4%A?ep=1");
  assert.equal(c.status, 400);
});

test("/watch escapes nothing dangerous into the iframe src", async () => {
  const html = await (await call('/watch/20?ep=1&lang="><script>x</script>')).text();
  assert.ok(!html.includes("<script>x"));
});

test("FRAME_ANCESTORS is configurable and header-injection safe", async () => {
  const ok = await call("/watch/20?ep=1", { env: { FRAME_ANCESTORS: "https://offanime.cc" } });
  assert.match(ok.headers.get("Content-Security-Policy"), /frame-ancestors https:\/\/offanime\.cc/);
  const bad = await call("/watch/20?ep=1", { env: { FRAME_ANCESTORS: "x\r\nSet-Cookie: a=b" } });
  assert.match(bad.headers.get("Content-Security-Policy"), /frame-ancestors \*/);
});

test("CORS: wildcard by default, allowlist when configured", async () => {
  assert.equal((await call("/api/info?id=1&ep=1")).headers.get("Access-Control-Allow-Origin"), "*");
  const env = { CORS_ORIGINS: "https://offanime.cc" };
  const yes = await call("/api/info?id=1&ep=1", { env, headers: { Origin: "https://offanime.cc" } });
  assert.equal(yes.headers.get("Access-Control-Allow-Origin"), "https://offanime.cc");
  const no = await call("/api/info?id=1&ep=1", { env, headers: { Origin: "https://evil.test" } });
  assert.equal(no.headers.get("Access-Control-Allow-Origin"), null);
});

test("OPTIONS -> 204, POST -> 405, unknown -> 404", async () => {
  assert.equal((await call("/api/info", { method: "OPTIONS" })).status, 204);
  assert.equal((await call("/api/info", { method: "POST" })).status, 405);
  assert.equal((await call("/nope")).status, 404);
});

test("trailing slashes are tolerated", async () => {
  assert.equal((await call("/api/info/?id=1&ep=1")).status, 200);
});

test("/api/debug is hidden unless DEBUG=true", async () => {
  assert.equal((await call("/api/debug")).status, 404);
  const r = await call("/api/debug", { env: { DEBUG: "true", FILTER_RULES_JSON: "{bad" } });
  assert.equal(r.status, 200);
  const j = await r.json();
  assert.equal(j.config.debug, true);
  assert.ok(j.warnings.length > 0);
});
