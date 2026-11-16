# megaplayproxy (OffAnime) — Cloudflare Worker

Generates MegaPlay embed URLs for OffAnime and serves a small player wrapper page.
Runs on the Cloudflare Workers free tier. **No runtime dependencies.**

## What it actually does (audit)

| Endpoint | Behavior |
|---|---|
| `GET /` | JSON status + example URLs |
| `GET /api/info?id&ep&lang&idType` | JSON with `embedUrl` (megaplay.buzz), `watchUrl`, `fullWatchUrl` |
| `GET /api/both?id&ep&idType` | Same for `sub` and `dub` |
| `GET /api/stream?...` | `302` redirect to the MegaPlay embed URL |
| `GET /watch/:id?ep&lang&idType` | HTML page with one `<iframe>` pointing at MegaPlay |
| `GET /player/:id?...` (new, optional) | Filtered HTML proxy, only when `PLAYER_MODE=proxy` |
| `GET /api/debug` (new) | Effective config, only when `DEBUG=true` |

**It is not a reverse proxy.** In the default mode the Worker only builds URLs, redirects, and serves
an iframe wrapper. The player HTML, scripts, ads, and video all load from the browser straight to
MegaPlay and its CDNs; none of that traffic touches the Worker.

MegaPlay URLs are built in exactly one place: `buildMegaPlayUrl()` in `src/urls.js`.

## Deploy (Cloudflare **Workers**, not Pages)

This is a Worker with no static build output, so use Workers. Pages is for static sites.

```bash
npm install                 # installs wrangler (dev dependency)
npm run dev                 # local dev at http://localhost:8787
npm test                    # automated tests
npm run deploy              # = wrangler deploy
```

Cloudflare dashboard (Workers Builds / Git integration):
- Build command: *(leave empty)*
- Deploy command: `npx wrangler deploy`
- Build output directory: *(none — not applicable)*
- Root directory: `/`

### Environment variables (`wrangler.jsonc` → `vars`; override per environment in the dashboard)

| Var | Default | Meaning |
|---|---|---|
| `PLAYER_MODE` | `direct` | `direct` = original behavior. `proxy` = `/watch` iframes the filtered `/player` route. **Rollback = set to `direct`.** |
| `FILTER_ENABLED` | `true` | Master switch. `false` makes `/player` a plain redirect. |
| `FILTER_BLOCK_KNOWN_AD_REQUESTS` | `true` | Apply `blockHosts` rules to script/iframe/img/link/embed/object tags. |
| `FILTER_HTML` | `true` | Apply `removeSelectors` rules. |
| `FAIL_OPEN` | `true` | On any proxy/rewrite/upstream failure, redirect to the normal embed instead of erroring. |
| `DEBUG` | `false` | Enables `/api/debug` and logs removed host/tag (never full URLs). Dev only. |
| `CORS_ORIGINS` | `*` | `*` or comma-separated origins. |
| `FRAME_ANCESTORS` | `*` | Who may embed `/watch`. Set to `https://offanime.cc https://www.offanime.cc` once confirmed. |
| `FRAME_SRC` | `https:` | CSP `frame-src` for `/watch` (`'self'` automatically in proxy mode). Tighten to `https://megaplay.buzz` only after verifying the player never redirects across hosts. |
| `FILTER_RULES_JSON` | empty rules | `{"blockHosts":[...],"removeSelectors":[...]}` |
| `UPSTREAM_TIMEOUT_MS` | `8000` | Proxy-mode upstream timeout (500–30000). |

No secrets are required.

## Compatibility with existing OffAnime URLs

Same routes, query parameters, JSON fields and redirect behavior. Differences to be aware of:
- `id` must now be 1–10 digits and `ep` 1–5 digits (anything else → `400`). Previously anything was accepted.
- `lang` / `idType` still coerce unknown values to `sub` / `anilist`.
- `/watch` now sends a CSP and `X-Content-Type-Options`; it still has **no** `sandbox` attribute.
- JSON/redirect responses carry short `Cache-Control` values (60–300 s).

## Ads and popups: what can and cannot be controlled

Cannot be controlled from this Worker (default mode and proxy mode alike):
- Anything the MegaPlay page or its scripts request directly from the browser: ad scripts, trackers, ad iframes, `window.open` popups, redirects of the top page. The Worker never sees them.
- Ads stitched into the video stream itself, if any (unverified). Segment requests go browser → CDN.
- Popups from a cross-origin iframe. The only browser mechanism that blocks them is the iframe `sandbox` attribute (without `allow-popups` / `allow-top-navigation`), which you found MegaPlay detects. This project does not try to hide or evade that detection.

Can be done (proxy mode, opt-in, rules you supply):
- Remove elements from the player **HTML document** that the Worker fetches and re-serves (matching `<script src>`, `<iframe src>`, etc. by host, or any CSS selector).
- Essential hosts are protected: `megaplay.buzz` and its subdomains can never be blocked, and `<video>`, `<source>`, `<track>` are never touched.

Proxy mode caveats (all **unverified** — no live access to MegaPlay was available while building this):
- Serving MegaPlay's HTML from your origin may break origin/referrer checks, relative `fetch('/…')` calls (a `<base>` tag is injected to help), or anti-embedding logic. If playback breaks, set `PLAYER_MODE=direct`. With `FAIL_OPEN=true`, upstream errors are redirected to the normal player automatically, but a page that loads and then misbehaves cannot be detected.
- Check MegaPlay's terms before modifying their player. If their ads are a condition of using the embed, proxy mode may not be permitted; a compliant alternative is to leave `direct` mode on, or ask MegaPlay about an ad-free or partner arrangement.
- Rules ship **empty**. No ad domain is hard-coded because none was verified.

## Finding real ad/tracking hosts (evidence first)

1. Open `https://megaplay.buzz/stream/ani/20/1/sub` (or your `/watch` page) in Chrome with DevTools → Network, tick *Preserve log*.
2. Play for ~60 s, reproduce a popup if one happens, then *Save all as HAR with content*.
3. Summarize without leaking tokens (prints host, masked path, type counts; **no query strings**):
   `npm run har -- capture.har`
4. Decide for yourself which hosts are ads. Generate a rules string:
   `npm run har -- capture.har --emit-rules ads.example.com`
5. Put it in `FILTER_RULES_JSON`, set `PLAYER_MODE=proxy`, test, and keep `direct` ready for rollback.
6. Never commit or share the raw `.har` (it contains tokens); `*.har` is git-ignored.

## Tests

`npm test` runs 39 tests with Node's built-in runner (API contracts, URL generation, sub/dub, validation,
redirects, CORS, security headers, filter rules, disabled mode, fail-open, upstream errors, Node-API guard).
`HTMLRewriter` only exists in the Workers runtime, so rewriter wiring is tested with a recording stand-in;
verify real rewriting with `npm run dev` and a manual browser check.

## Needs manual verification in a browser

Sub/dub playback, episode switching, fullscreen, autoplay, subtitles, mobile, and proxy mode behavior.
