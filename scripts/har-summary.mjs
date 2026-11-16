#!/usr/bin/env node
// Summarize a browser HAR file WITHOUT leaking tokens: only host, path (no query,
// no fragment, long segments masked), type and counts are printed.
// It does NOT guess which hosts are ads - that is your call, from the evidence.
//
// Usage:
//   node scripts/har-summary.mjs capture.har
//   node scripts/har-summary.mjs capture.har --emit-rules ads.example.com,*.track.example.net
import { readFileSync } from "node:fs";

const MEDIA_RE = /\.(m3u8|ts|m4s|mp4|webm|vtt|srt|ass|key)$/i;

export function maskPath(pathname) {
  return pathname
    .split("/")
    .map((seg) => (seg.length > 24 || /^[0-9a-f-]{16,}$/i.test(seg) ? "<masked>" : seg))
    .join("/");
}

export function classify(entry) {
  const mime = (entry.response?.content?.mimeType || "").toLowerCase();
  let path = "";
  try {
    path = new URL(entry.request.url).pathname;
  } catch {}
  if (MEDIA_RE.test(path) || mime.includes("mpegurl") || mime.startsWith("video/")) return "media";
  if (mime.includes("vtt") || mime.includes("subrip")) return "subtitle";
  if (mime.includes("html")) return "document";
  if (mime.includes("javascript")) return "script";
  if (mime.includes("json")) return "api";
  if (mime.startsWith("image/")) return "image";
  return "other";
}

export function summarize(har) {
  const hosts = new Map();
  for (const entry of har?.log?.entries ?? []) {
    let u;
    try {
      u = new URL(entry.request.url);
    } catch {
      continue;
    }
    const h = hosts.get(u.hostname) ?? { total: 0, kinds: {}, samples: new Set() };
    h.total++;
    const kind = classify(entry);
    h.kinds[kind] = (h.kinds[kind] || 0) + 1;
    if (h.samples.size < 3) h.samples.add(maskPath(u.pathname));
    hosts.set(u.hostname, h);
  }
  return hosts;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [file, flag, list] = process.argv.slice(2);
  if (!file) {
    console.error("usage: har-summary.mjs <file.har> [--emit-rules host1,host2]");
    process.exit(1);
  }
  const hosts = summarize(JSON.parse(readFileSync(file, "utf8")));
  if (flag === "--emit-rules") {
    const blockHosts = (list || "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
    console.log(JSON.stringify({ blockHosts, removeSelectors: [] }));
  } else {
    for (const [host, h] of [...hosts].sort((a, b) => b[1].total - a[1].total)) {
      console.log(`${host}  total=${h.total}  ${JSON.stringify(h.kinds)}`);
      for (const s of h.samples) console.log(`    ${s}`);
    }
  }
}
