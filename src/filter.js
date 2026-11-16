// Filtering engine for HTML that THIS Worker fetches and re-serves (proxy mode only).
// It can never touch requests the browser sends directly to other domains.
//
// Rules ship EMPTY: no ad domain or selector is hard-coded, because none has been
// verified against live upstream traffic. Add rules from your own HAR evidence.

import { UPSTREAM_ORIGIN } from "./urls.js";
import { hostMatchesRule, isProtectedHost } from "./config.js";

// Elements whose URL attribute may be blocked. <video>/<source>/<track> are
// intentionally excluded so media segments and subtitles are never affected.
export const BLOCKABLE = [
  ["script", "src"],
  ["iframe", "src"],
  ["img", "src"],
  ["link", "href"],
  ["embed", "src"],
  ["object", "data"],
];

/** Pure decision function: should this URL be blocked under the given rules? */
export function shouldBlockUrl(rawUrl, baseUrl, blockHosts) {
  if (!rawUrl || !blockHosts.length) return false;
  let u;
  try {
    u = new URL(rawUrl, baseUrl);
  } catch {
    return false;
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") return false;
  const host = u.hostname.toLowerCase();
  if (isProtectedHost(host)) return false;
  return blockHosts.some((rule) => hostMatchesRule(host, rule));
}

/**
 * Builds an HTMLRewriter for the upstream player page.
 * `onRemove` receives {tag, host} or {selector} — never full URLs (tokens).
 * Throws if HTMLRewriter is unavailable or a selector is rejected; callers fail open.
 */
export function createRewriter(config, upstreamUrl, onRemove = () => {}, Ctor = globalThis.HTMLRewriter) {
  if (typeof Ctor !== "function") throw new Error("HTMLRewriter unavailable");
  const rw = new Ctor();

  // Keep relative URLs resolving against the real player origin, exactly as in direct mode.
  rw.on("head", {
    element(el) {
      el.prepend(`<base href="${upstreamUrl}">`, { html: true });
    },
  });
  // Drop any <base> the upstream page declares; ours (prepended above) wins.
  rw.on("base", {
    element(el) {
      el.remove();
    },
  });

  const { blockHosts, removeSelectors } = config.rules;

  if (config.blockKnownAdRequests && blockHosts.length) {
    for (const [tag, attr] of BLOCKABLE) {
      rw.on(`${tag}[${attr}]`, {
        element(el) {
          const value = el.getAttribute(attr);
          if (shouldBlockUrl(value, upstreamUrl, blockHosts)) {
            let host = "";
            try {
              host = new URL(value, upstreamUrl).hostname;
            } catch {}
            el.remove();
            onRemove({ tag, host });
          }
        },
      });
    }
  }

  if (config.filterHTML) {
    for (const selector of removeSelectors) {
      rw.on(selector, {
        element(el) {
          el.remove();
          onRemove({ selector });
        },
      });
    }
  }

  return rw;
}

export { UPSTREAM_ORIGIN };
