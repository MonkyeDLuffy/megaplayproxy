import express from "express";
import cors from "cors";

const app = express();
const PORT = process.env.PORT || 5000;

app.use(cors());

function cleanLang(lang = "sub") {
  return lang === "dub" ? "dub" : "sub";
}

function cleanIdType(idType = "anilist") {
  return idType === "mal" ? "mal" : "anilist";
}

function buildMegaPlayUrl(id, ep, lang = "sub", idType = "anilist") {
  const type = cleanLang(lang);
  const source = cleanIdType(idType);

  if (source === "mal") {
    return `https://megaplay.buzz/stream/mal/${id}/${ep}/${type}`;
  }

  return `https://megaplay.buzz/stream/ani/${id}/${ep}/${type}`;
}

app.get("/", (req, res) => {
  res.json({
    status: "ok",
    message: "MegaPlay provider running 🚀",
    examples: {
      anilist: "/watch/189046?ep=1&lang=sub&idType=anilist",
      mal: "/watch/54857?ep=1&lang=sub&idType=mal",
      stream: "/api/stream?id=189046&ep=1&lang=sub&idType=anilist",
    },
  });
});

app.get("/api/info", (req, res) => {
  const { id, anilistId, malId, ep, lang = "sub", idType = "anilist" } = req.query;

  const finalId = id || anilistId || malId;

  if (!finalId) return res.status(400).json({ error: "Missing id" });
  if (!ep) return res.status(400).json({ error: "Missing episode number" });

  const source = cleanIdType(idType);
  const type = cleanLang(lang);
  const embedUrl = buildMegaPlayUrl(finalId, ep, type, source);

  res.json({
    provider: "megaplay",
    playerType: "iframe",
    id: String(finalId),
    idType: source,
    episode: Number(ep),
    lang: type,
    embedUrl,
    watchUrl: `/watch/${encodeURIComponent(finalId)}?ep=${encodeURIComponent(ep)}&lang=${type}&idType=${source}`,
    fullWatchUrl: `${req.protocol}://${req.get("host")}/watch/${encodeURIComponent(finalId)}?ep=${encodeURIComponent(ep)}&lang=${type}&idType=${source}`,
  });
});

app.get("/api/both", (req, res) => {
  const { id, anilistId, malId, ep, idType = "anilist" } = req.query;

  const finalId = id || anilistId || malId;

  if (!finalId) return res.status(400).json({ error: "Missing id" });
  if (!ep) return res.status(400).json({ error: "Missing episode number" });

  const source = cleanIdType(idType);

  res.json({
    provider: "megaplay",
    playerType: "iframe",
    id: String(finalId),
    idType: source,
    episode: Number(ep),
    sub: {
      lang: "sub",
      embedUrl: buildMegaPlayUrl(finalId, ep, "sub", source),
      watchUrl: `/watch/${encodeURIComponent(finalId)}?ep=${encodeURIComponent(ep)}&lang=sub&idType=${source}`,
      fullWatchUrl: `${req.protocol}://${req.get("host")}/watch/${encodeURIComponent(finalId)}?ep=${encodeURIComponent(ep)}&lang=sub&idType=${source}`,
    },
    dub: {
      lang: "dub",
      embedUrl: buildMegaPlayUrl(finalId, ep, "dub", source),
      watchUrl: `/watch/${encodeURIComponent(finalId)}?ep=${encodeURIComponent(ep)}&lang=dub&idType=${source}`,
      fullWatchUrl: `${req.protocol}://${req.get("host")}/watch/${encodeURIComponent(finalId)}?ep=${encodeURIComponent(ep)}&lang=dub&idType=${source}`,
    },
  });
});

app.get("/api/stream", (req, res) => {
  const { id, anilistId, malId, ep, lang = "sub", idType = "anilist" } = req.query;

  const finalId = id || anilistId || malId;

  if (!finalId) return res.status(400).json({ error: "Missing id" });
  if (!ep) return res.status(400).json({ error: "Missing episode number" });

  const embedUrl = buildMegaPlayUrl(finalId, ep, lang, idType);
  res.redirect(embedUrl);
});

app.get("/watch/:id", (req, res) => {
  const { id } = req.params;
  const { ep, lang = "sub", idType = "anilist" } = req.query;

  if (!id) return res.status(400).send("Missing ID");
  if (!ep) return res.status(400).send("Missing episode number");

  const embedUrl = buildMegaPlayUrl(id, ep, lang, idType);

  res.send(`
<!DOCTYPE html>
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
</html>
  `);
});

app.listen(PORT, () => {
  console.log("Server running on http://localhost:" + PORT);
});
