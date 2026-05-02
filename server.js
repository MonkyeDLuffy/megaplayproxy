import express from "express";
import cors from "cors";

const app = express();
const PORT = process.env.PORT || 5000;

app.use(cors());

function cleanLang(lang = "sub") {
  return lang === "dub" ? "dub" : "sub";
}

function buildMegaPlayUrl(anilistId, ep, lang = "sub") {
  const type = cleanLang(lang);
  return `https://megaplay.buzz/stream/ani/${anilistId}/${ep}/${type}`;
}

app.get("/", (req, res) => {
  res.json({
    status: "ok",
    message: "MegaPlay AniList provider running 🚀",
    examples: {
      info: "/api/info?anilistId=20&ep=30&lang=sub",
      both: "/api/both?anilistId=20&ep=30",
      stream: "/api/stream?anilistId=20&ep=30&lang=sub",
      watch: "/watch/20?ep=30&lang=sub"
    }
  });
});

// JSON info for one language
app.get("/api/info", (req, res) => {
  const { anilistId, ep, lang = "sub" } = req.query;

  if (!anilistId) return res.status(400).json({ error: "Missing anilistId" });
  if (!ep) return res.status(400).json({ error: "Missing episode number" });

  const type = cleanLang(lang);
  const embedUrl = buildMegaPlayUrl(anilistId, ep, type);

  res.json({
    provider: "megaplay",
    playerType: "iframe",
    anilistId: String(anilistId),
    episode: Number(ep),
    lang: type,
    embedUrl,
    watchUrl: `/watch/${encodeURIComponent(anilistId)}?ep=${encodeURIComponent(ep)}&lang=${type}`,
    fullWatchUrl: `${req.protocol}://${req.get("host")}/watch/${encodeURIComponent(anilistId)}?ep=${encodeURIComponent(ep)}&lang=${type}`
  });
});

// JSON info for sub + dub
app.get("/api/both", (req, res) => {
  const { anilistId, ep } = req.query;

  if (!anilistId) return res.status(400).json({ error: "Missing anilistId" });
  if (!ep) return res.status(400).json({ error: "Missing episode number" });

  res.json({
    provider: "megaplay",
    playerType: "iframe",
    anilistId: String(anilistId),
    episode: Number(ep),
    sub: {
      lang: "sub",
      embedUrl: buildMegaPlayUrl(anilistId, ep, "sub"),
      watchUrl: `/watch/${encodeURIComponent(anilistId)}?ep=${encodeURIComponent(ep)}&lang=sub`,
      fullWatchUrl: `${req.protocol}://${req.get("host")}/watch/${encodeURIComponent(anilistId)}?ep=${encodeURIComponent(ep)}&lang=sub`
    },
    dub: {
      lang: "dub",
      embedUrl: buildMegaPlayUrl(anilistId, ep, "dub"),
      watchUrl: `/watch/${encodeURIComponent(anilistId)}?ep=${encodeURIComponent(ep)}&lang=dub`,
      fullWatchUrl: `${req.protocol}://${req.get("host")}/watch/${encodeURIComponent(anilistId)}?ep=${encodeURIComponent(ep)}&lang=dub`
    }
  });
});

// Redirect directly to MegaPlay
app.get("/api/stream", (req, res) => {
  const { anilistId, ep, lang = "sub" } = req.query;

  if (!anilistId) return res.status(400).json({ error: "Missing anilistId" });
  if (!ep) return res.status(400).json({ error: "Missing episode number" });

  const embedUrl = buildMegaPlayUrl(anilistId, ep, lang);
  res.redirect(embedUrl);
});

// Player page
app.get("/watch/:anilistId", (req, res) => {
  const { anilistId } = req.params;
  const { ep, lang = "sub" } = req.query;

  if (!anilistId) return res.status(400).send("Missing AniList ID");
  if (!ep) return res.status(400).send("Missing episode number");

  const embedUrl = buildMegaPlayUrl(anilistId, ep, lang);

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
