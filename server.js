// Cloudflare Worker entry point - MegaPlay provider for OffAnime.
//
// Existing endpoints (unchanged contracts):
//   GET /                 status + examples
//   GET /api/info         JSON for one episode/language
//   GET /api/both         JSON for sub + dub
//   GET /api/stream       302 redirect to the MegaPlay embed URL
//   GET /watch/:id        HTML wrapper page containing the player iframe
// New, optional:
//   GET /player/:id       filtered HTML proxy (only when PLAYER_MODE=proxy)
//   GET /api/debug        effective config (only when DEBUG=true)

import { loadConfig } from "./src/config.js";
import {
  buildMegaPlayUrl,
  buildWatchPath,
  buildPlayerPath,
  cleanIdType,
  cleanLang,
  getCommonParams,
  validateIdEp,
} from "./src/urls.js";
import {
  corsHeaders,
  json,
  redirect,
  renderWatchPage,
  watchPageHeaders,
} from "./src/http.js";
import { handlePlayer } from "./src/player.js";

const CACHE_JSON = { "Cache-Control": "public, max-age=300" };

function handleHome(origin, cors) {
  return json(
    {
      status: "ok",
      message: "MegaPlay provider running 🚀",
      examples: {
        anilist: `${origin}/watch/189046?ep=1&lang=sub&idType=anilist`,
        mal: `${origin}/watch/54857?ep=1&lang=sub&idType=mal`,
        stream: `${origin}/api/stream?id=189046&ep=1&lang=sub&idType=anilist`,
        info: `${origin}/api/info?id=189046&ep=1&lang=sub&idType=anilist`,
        both: `${origin}/api/both?id=189046&ep=1&idType=anilist`,
      },
    },
    200,
    { ...cors, "Cache-Control": "public, max-age=60" },
  );
}

function handleInfo(url, cors) {
  const { id, ep, lang, idType } = getCommonParams(url.searchParams);
  const err = validateIdEp(id, ep);
  if (err) return json({ error: err }, 400, cors);

  const source = cleanIdType(idType);
  const type = cleanLang(lang);
  const watchUrl = buildWatchPath(id, ep, type, source);

  return json(
    {
      provider: "megaplay",
      playerType: "iframe",
      id: String(id),
      idType: source,
      episode: Number(ep),
      lang: type,
      embedUrl: buildMegaPlayUrl(id, ep, type, source),
      watchUrl,
      fullWatchUrl: `${url.origin}${watchUrl}`,
    },
    200,
    { ...cors, ...CACHE_JSON },
  );
}

function handleBoth(url, cors) {
  const { id, ep, idType } = getCommonParams(url.searchParams);
  const err = validateIdEp(id, ep);
  if (err) return json({ error: err }, 400, cors);

  const source = cleanIdType(idType);
  const make = (lang) => {
    const watchUrl = buildWatchPath(id, ep, lang, source);
    return {
      lang,
      embedUrl: buildMegaPlayUrl(id, ep, lang, source),
      watchUrl,
      fullWatchUrl: `${url.origin}${watchUrl}`,
    };
  };

  return json(
    {
      provider: "megaplay",
      playerType: "iframe",
      id: String(id),
      idType: source,
      episode: Number(ep),
      sub: make("sub"),
      dub: make("dub"),
    },
    200,
    { ...cors, ...CACHE_JSON },
  );
}

function handleStream(url, cors) {
  const { id, ep, lang, idType } = getCommonParams(url.searchParams);
  const err = validateIdEp(id, ep);
  if (err) return json({ error: err }, 400, cors);
  return redirect(buildMegaPlayUrl(id, ep, lang, idType));
}

function handleWatch(url, id, config) {
  const { ep, lang, idType } = getCommonParams(url.searchParams);
  const err = validateIdEp(id, ep);
  if (err) {
    // Preserve the original plain-text error style for this route.
    return new Response(err === "Missing id" ? "Missing ID" : err, { status: 400 });
  }

  // Direct mode (default) = original behavior: iframe points at MegaPlay.
  // Proxy mode: iframe points at this Worker's filtered /player route.
  const src =
    config.playerMode === "proxy"
      ? buildPlayerPath(id, ep, cleanLang(lang), cleanIdType(idType))
      : buildMegaPlayUrl(id, ep, lang, idType);

  const headers = watchPageHeaders(config);
  if (config.playerMode === "proxy" && config.frameSrc === "https:") {
    headers["Content-Security-Policy"] = headers["Content-Security-Policy"].replace(
      "frame-src https:",
      "frame-src 'self'",
    );
  }
  return new Response(renderWatchPage(src), { headers });
}

export default {
  async fetch(request, env) {
    const config = loadConfig(env);
    const cors = corsHeaders(config, request);

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: cors });
    }
    if (request.method !== "GET" && request.method !== "HEAD") {
      return json({ error: "Method not allowed" }, 405, { ...cors, Allow: "GET, HEAD, OPTIONS" });
    }

    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, "") || "/";

    try {
      if (path === "/") return handleHome(url.origin, cors);
      if (path === "/api/info") return handleInfo(url, cors);
      if (path === "/api/both") return handleBoth(url, cors);
      if (path === "/api/stream") return handleStream(url, cors);

      if (path === "/api/debug" && config.debug) {
        const { warnings, ...effective } = config;
        return json({ config: effective, warnings }, 200, { ...cors, "Cache-Control": "no-store" });
      }

      if (path.startsWith("/watch/")) {
        let id;
        try {
          id = decodeURIComponent(path.slice("/watch/".length));
        } catch {
          return new Response("Invalid id", { status: 400 });
        }
        return handleWatch(url, id, config);
      }

      if (path.startsWith("/player/")) {
        return await handlePlayer(url, config, { requestHeaders: request.headers });
      }

      return json({ error: "Not found" }, 404, cors);
    } catch {
      // Never leak internals or tokens in error bodies.
      return json({ error: "Internal error" }, 500, { ...cors, "Cache-Control": "no-store" });
    }
  },
};
