// Cloudflare Worker - MegaPlay provider (no dependencies needed)

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
  "Access-Control-Allow-Headers": "*",
};

function cleanLang(lang = "sub") {
  return lang === "dub" ? "dub" : "sub";
}

function cleanIdType(idType = "anilist") {
  return idType === "mal" ? "mal" : "anilist";
}

function buildMegaPlayUrl(id, ep, lang = "sub", idType = "anilist") {
  const type = cleanLang(lang);
  const source = cleanIdType(idType);
  const safeId = encodeURIComponent(id);
  const safeEp = encodeURIComponent(ep);

  if (source === "mal") {
    return `https://megaplay.buzz/stream/mal/${safeId}/${safeEp}/${type}`;
  }
  return `https://megaplay.buzz/stream/ani/${safeId}/${safeEp}/${type}`;
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data, null, 2), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...CORS_HEADERS,
    },
  });
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function buildWatchPath(id, ep, lang, idType) {
  return `/watch/${encodeURIComponent(id)}?ep=${encodeURIComponent(ep)}&lang=${lang}&idType=${idType}`;
}

function getCommonParams(searchParams) {
  const id =
    searchParams.get("id") ||
    searchParams.get("anilistId") ||
    searchParams.get("malId");
  const ep = searchParams.get("ep");
  const lang = searchParams.get("lang") || "sub";
  const idType = searchParams.get("idType") || "anilist";
  return { id, ep, lang, idType };
}

function handleHome(origin) {
  return json({
    status: "ok",
    message: "MegaPlay provider running 🚀",
    examples: {
      anilist: `${origin}/watch/189046?ep=1&lang=sub&idType=anilist`,
      mal: `${origin}/watch/54857?ep=1&lang=sub&idType=mal`,
      stream: `${origin}/api/stream?id=189046&ep=1&lang=sub&idType=anilist`,
      info: `${origin}/api/info?id=189046&ep=1&lang=sub&idType=anilist`,
      both: `${origin}/api/both?id=189046&ep=1&idType=anilist`,
    },
  });
}

function handleInfo(url) {
  const { id, ep, lang, idType } = getCommonParams(url.searchParams);

  if (!id) return json({ error: "Missing id" }, 400);
  if (!ep) return json({ error: "Missing episode number" }, 400);

  const source = cleanIdType(idType);
  const type = cleanLang(lang);
  const watchUrl = buildWatchPath(id, ep, type, source);

  return json({
    provider: "megaplay",
    playerType: "iframe",
    id: String(id),
    idType: source,
    episode: Number(ep),
    lang: type,
    embedUrl: buildMegaPlayUrl(id, ep, type, source),
    watchUrl,
    fullWatchUrl: `${url.origin}${watchUrl}`,
  });
}

function handleBoth(url) {
  const { id, ep, idType } = getCommonParams(url.searchParams);

  if (!id) return json({ error: "Missing id" }, 400);
  if (!ep) return json({ error: "Missing episode number" }, 400);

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

  return json({
    provider: "megaplay",
    playerType: "iframe",
    id: String(id),
    idType: source,
    episode: Number(ep),
    sub: make("sub"),
    dub: make("dub"),
  });
}

function handleStream(url) {
  const { id, ep, lang, idType } = getCommonParams(url.searchParams);

  if (!id) return json({ error: "Missing id" }, 400);
  if (!ep) return json({ error: "Missing episode number" }, 400);

  const embedUrl = buildMegaPlayUrl(id, ep, lang, idType);
  return Response.redirect(embedUrl, 302);
}

function handleWatch(url, id) {
  const ep = url.searchParams.get("ep");
  const lang = url.searchParams.get("lang") || "sub";
  const idType = url.searchParams.get("idType") || "anilist";

  if (!id) return new Response("Missing ID", { status: 400 });
  if (!ep) return new Response("Missing episode number", { status: 400 });

  const embedUrl = escapeHtml(buildMegaPlayUrl(id, ep, lang, idType));

  const html = `<!DOCTYPE html>
<html>
<head>
  <title>MegaPlay Player</title>
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <style>
    html, body {
      margin: 0;
      padding: 0;
      background: black;
      width: 100%;
      height: 100%;
      overflow: hidden;
    }
    iframe {
      width: 100%;
      height: 100vh;
      border: none;
      background: black;
    }
  </style>
</head>
<body>
  <iframe
    src="${embedUrl}"
    allowfullscreen
    allow="autoplay; encrypted-media; fullscreen; picture-in-picture"
  ></iframe>
</body>
</html>`;

  return new Response(html, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      ...CORS_HEADERS,
    },
  });
}

export default {
  async fetch(request) {
    // CORS preflight
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    if (request.method !== "GET" && request.method !== "HEAD") {
      return json({ error: "Method not allowed" }, 405);
    }

    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, "") || "/";

    try {
      if (path === "/") return handleHome(url.origin);
      if (path === "/api/info") return handleInfo(url);
      if (path === "/api/both") return handleBoth(url);
      if (path === "/api/stream") return handleStream(url);

      if (path.startsWith("/watch/")) {
        const id = decodeURIComponent(path.slice("/watch/".length));
        return handleWatch(url, id);
      }

      return json({ error: "Not found" }, 404);
    } catch (err) {
      return json({ error: "Internal error", message: String(err) }, 500);
    }
  },
};
