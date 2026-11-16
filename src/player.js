// Optional proxy mode: GET /player/:id?ep=&lang=&idType=
// Fetches the MegaPlay player HTML server-side, applies configurable filtering with
// HTMLRewriter, and streams it back. Only the HTML document passes through the Worker;
// scripts, media and API calls still go from the browser straight to their own hosts.
//
// Disabled unless PLAYER_MODE=proxy. Any failure fails open (302 to the normal embed)
// unless FAIL_OPEN=false.

import { buildMegaPlayUrl, getCommonParams, validateIdEp, UPSTREAM_ORIGIN } from "./urls.js";
import { createRewriter } from "./filter.js";
import { json, redirect } from "./http.js";

function filteringActive(config) {
  return (
    config.playerMode === "proxy" &&
    config.enabled &&
    (config.blockKnownAdRequests || config.filterHTML)
  );
}

export async function handlePlayer(url, config, deps = {}) {
  const doFetch = deps.fetch || globalThis.fetch.bind(globalThis);
  const Ctor = deps.HTMLRewriter || globalThis.HTMLRewriter;
  const reqHeaders = deps.requestHeaders || new Headers();

  const parts = url.pathname.replace(/\/+$/, "").split("/");
  let id;
  try {
    id = decodeURIComponent(parts[2] || "");
  } catch {
    return new Response("Invalid id", { status: 400 });
  }
  const { ep, lang, idType } = getCommonParams(url.searchParams);

  const err = validateIdEp(id, ep);
  if (err) return new Response(err, { status: 400 });

  const upstreamUrl = buildMegaPlayUrl(id, ep, lang, idType);

  // Rollback / disabled: plain redirect to the unfiltered player.
  if (!filteringActive(config)) return redirect(upstreamUrl);

  const failOpen = (reason) => {
    if (config.debug) console.log("[player] fail-open:", reason);
    return config.failOpen
      ? redirect(upstreamUrl, { "Cache-Control": "no-store" })
      : json({ error: "Upstream unavailable" }, 502, { "Cache-Control": "no-store" });
  };

  try {
    // SSRF guard: the URL is built from validated digits, but assert the origin anyway.
    if (new URL(upstreamUrl).origin !== UPSTREAM_ORIGIN) return failOpen("origin mismatch");

    // Minimal outbound headers. No cookies, no Referer, no client IP headers.
    const outbound = { Accept: "text/html,application/xhtml+xml" };
    const ua = reqHeaders.get("User-Agent");
    const al = reqHeaders.get("Accept-Language");
    if (ua) outbound["User-Agent"] = ua;
    if (al) outbound["Accept-Language"] = al;

    const upstream = await doFetch(upstreamUrl, {
      method: "GET",
      headers: outbound,
      redirect: "manual",
      signal: AbortSignal.timeout(config.upstreamTimeoutMs),
    });

    const type = (upstream.headers.get("Content-Type") || "").toLowerCase();
    if (upstream.status !== 200 || !type.includes("text/html") || !upstream.body) {
      return failOpen(`upstream status ${upstream.status}`);
    }

    const rewriter = createRewriter(
      config,
      upstreamUrl,
      (info) => {
        if (config.debug) console.log("[filter] removed", JSON.stringify(info));
      },
      Ctor,
    );

    // Build our own headers; never forward upstream Set-Cookie, CSP, X-Frame-Options, etc.
    const out = new Response(upstream.body, {
      status: 200,
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "strict-origin-when-cross-origin",
        "Cache-Control": "no-store",
      },
    });
    return rewriter.transform(out);
  } catch (e) {
    return failOpen(e && e.name ? e.name : "error");
  }
}
