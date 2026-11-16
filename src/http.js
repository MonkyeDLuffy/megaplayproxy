// Response helpers: JSON, CORS, security headers, watch-page HTML.

export function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

export function corsHeaders(config, request) {
  const base = {
    "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "86400",
  };
  if (config.corsOrigins.includes("*")) {
    return { ...base, "Access-Control-Allow-Origin": "*" };
  }
  const origin = request.headers.get("Origin");
  if (origin && config.corsOrigins.includes(origin)) {
    return { ...base, "Access-Control-Allow-Origin": origin, Vary: "Origin" };
  }
  return { ...base, Vary: "Origin" };
}

export function json(data, status = 200, extra = {}) {
  return new Response(JSON.stringify(data, null, 2), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "X-Content-Type-Options": "nosniff",
      ...extra,
    },
  });
}

export function redirect(location, extra = {}) {
  // Response.redirect() returns immutable headers in workerd, so build manually.
  return new Response(null, {
    status: 302,
    headers: { Location: location, "Cache-Control": "public, max-age=60", ...extra },
  });
}

export function watchPageHeaders(config) {
  const csp = [
    "default-src 'none'",
    `frame-src ${config.frameSrc}`,
    "style-src 'unsafe-inline'",
    "base-uri 'none'",
    "form-action 'none'",
    `frame-ancestors ${config.frameAncestors}`,
  ].join("; ");
  return {
    "Content-Type": "text/html; charset=utf-8",
    "Content-Security-Policy": csp,
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Cache-Control": "public, max-age=60",
  };
}

// NOTE: deliberately no `sandbox` attribute — the upstream player detects it.
export function renderWatchPage(src) {
  return `<!DOCTYPE html>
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
    src="${escapeHtml(src)}"
    title="Player"
    allowfullscreen
    allow="autoplay; encrypted-media; fullscreen; picture-in-picture"
  ></iframe>
</body>
</html>`;
}
