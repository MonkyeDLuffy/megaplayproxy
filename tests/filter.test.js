import test from "node:test";
import assert from "node:assert/strict";
import { loadConfig } from "../src/config.js";
import { shouldBlockUrl, createRewriter } from "../src/filter.js";
import { FakeRewriter, fakeElement } from "./helpers.js";

const UP = "https://megaplay.buzz/stream/ani/20/1/sub";
const rules = (o) => JSON.stringify(o);

test("config: rules default to empty (nothing is blocked out of the box)", () => {
  const c = loadConfig({});
  assert.deepEqual(c.rules, { blockHosts: [], removeSelectors: [] });
  assert.equal(c.enabled, true);
  assert.equal(c.failOpen, true);
  assert.equal(c.playerMode, "direct");
});

test("config: validates and sanitizes rules", () => {
  const c = loadConfig({
    FILTER_RULES_JSON: rules({
      blockHosts: ["Ads.Example.com", "*.track.example.net", "megaplay.buzz", "*.megaplay.buzz", "*.buzz", "not a host", "localhost", 5],
      removeSelectors: ["div.popup", "bad{sel}", "x".repeat(300)],
    }),
  });
  assert.deepEqual(c.rules.blockHosts, ["ads.example.com", "*.track.example.net"]);
  assert.deepEqual(c.rules.removeSelectors, ["div.popup"]);
  assert.ok(c.warnings.length >= 5);
});

test("config: invalid JSON / invalid mode fall back safely", () => {
  const c = loadConfig({ FILTER_RULES_JSON: "{oops", PLAYER_MODE: "weird" });
  assert.deepEqual(c.rules.blockHosts, []);
  assert.equal(c.playerMode, "direct");
  assert.equal(c.warnings.length, 2);
});

test("shouldBlockUrl: exact, wildcard, relative, protocol-relative", () => {
  const hosts = ["ads.example.com", "*.track.example.net"];
  assert.equal(shouldBlockUrl("https://ads.example.com/x.js?token=1", UP, hosts), true);
  assert.equal(shouldBlockUrl("//ads.example.com/x.js", UP, hosts), true);
  assert.equal(shouldBlockUrl("https://a.b.track.example.net/p", UP, hosts), true);
  assert.equal(shouldBlockUrl("https://track.example.net/p", UP, hosts), false); // wildcard needs a subdomain
  assert.equal(shouldBlockUrl("https://other.example.com/x.js", UP, hosts), false);
  assert.equal(shouldBlockUrl("/static/player.js", UP, hosts), false); // relative -> upstream host
});

test("shouldBlockUrl never blocks the upstream/protected host or non-http schemes", () => {
  assert.equal(shouldBlockUrl("https://megaplay.buzz/a.js", UP, ["megaplay.buzz"]), false);
  assert.equal(shouldBlockUrl("https://cdn.megaplay.buzz/a.js", UP, ["cdn.megaplay.buzz"]), false);
  assert.equal(shouldBlockUrl("data:text/javascript,1", UP, ["ads.example.com"]), false);
  assert.equal(shouldBlockUrl("", UP, ["ads.example.com"]), false);
  assert.equal(shouldBlockUrl("http://[bad", UP, ["ads.example.com"]), false);
});

test("createRewriter registers only what the config enables", () => {
  const config = loadConfig({
    FILTER_RULES_JSON: rules({ blockHosts: ["ads.example.com"], removeSelectors: ["div.popup"] }),
  });
  createRewriter(config, UP, () => {}, FakeRewriter);
  const sels = FakeRewriter.last.handlers.map((h) => h.selector);
  assert.ok(sels.includes("head") && sels.includes("base"));
  assert.ok(sels.includes("script[src]") && sels.includes("iframe[src]"));
  assert.ok(sels.includes("div.popup"));
  // media elements must never be touched
  assert.ok(!sels.some((s) => /^(video|source|track|audio)/.test(s)));
});

test("createRewriter: blockKnownAdRequests=false / filterHTML=false disable those parts", () => {
  const base = { FILTER_RULES_JSON: rules({ blockHosts: ["ads.example.com"], removeSelectors: ["div.popup"] }) };
  createRewriter(loadConfig({ ...base, FILTER_BLOCK_KNOWN_AD_REQUESTS: "false", FILTER_HTML: "false" }), UP, () => {}, FakeRewriter);
  const sels = FakeRewriter.last.handlers.map((h) => h.selector);
  assert.deepEqual(sels, ["head", "base"]);
});

test("rewriter handlers: block matching script, keep others, report host only", () => {
  const config = loadConfig({ FILTER_RULES_JSON: rules({ blockHosts: ["ads.example.com"], removeSelectors: ["div.popup"] }) });
  const seen = [];
  createRewriter(config, UP, (i) => seen.push(i), FakeRewriter);
  const h = (s) => FakeRewriter.last.handlers.find((x) => x.selector === s).handler;

  const bad = fakeElement({ src: "https://ads.example.com/a.js?token=SECRET" });
  const good = fakeElement({ src: "https://megaplay.buzz/player.js" });
  h("script[src]").element(bad);
  h("script[src]").element(good);
  assert.equal(bad.removed, true);
  assert.equal(good.removed, false);
  assert.deepEqual(seen[0], { tag: "script", host: "ads.example.com" });
  assert.ok(!JSON.stringify(seen).includes("SECRET"));

  const pop = fakeElement();
  h("div.popup").element(pop);
  assert.equal(pop.removed, true);

  const head = fakeElement();
  h("head").element(head);
  assert.equal(head.prepended, `<base href="${UP}">`);
  const base = fakeElement({ href: "https://x.test/" });
  h("base").element(base);
  assert.equal(base.removed, true);
});

test("createRewriter throws when HTMLRewriter is unavailable (callers fail open)", () => {
  assert.throws(() => createRewriter(loadConfig({}), UP, () => {}, undefined), /unavailable/);
});
