// URL construction + input validation. Pure functions, no runtime APIs.

export const UPSTREAM_ORIGIN = "https://megaplay.buzz";
export const UPSTREAM_HOST = "megaplay.buzz";

// AniList / MAL ids and episode numbers are positive integers.
const ID_RE = /^\d{1,10}$/;
const EP_RE = /^\d{1,5}$/;

export function cleanLang(lang = "sub") {
  return lang === "dub" ? "dub" : "sub";
}

export function cleanIdType(idType = "anilist") {
  return idType === "mal" ? "mal" : "anilist";
}

export function getCommonParams(searchParams) {
  return {
    id:
      searchParams.get("id") ||
      searchParams.get("anilistId") ||
      searchParams.get("malId"),
    ep: searchParams.get("ep"),
    lang: searchParams.get("lang") || "sub",
    idType: searchParams.get("idType") || "anilist",
  };
}

/** Returns an error message string, or null when valid. */
export function validateIdEp(id, ep) {
  if (!id) return "Missing id";
  if (!ep) return "Missing episode number";
  if (!ID_RE.test(String(id))) return "Invalid id";
  if (!EP_RE.test(String(ep))) return "Invalid episode number";
  return null;
}

export function buildMegaPlayUrl(id, ep, lang = "sub", idType = "anilist") {
  const type = cleanLang(lang);
  const source = cleanIdType(idType);
  const safeId = encodeURIComponent(id);
  const safeEp = encodeURIComponent(ep);
  const kind = source === "mal" ? "mal" : "ani";
  return `${UPSTREAM_ORIGIN}/stream/${kind}/${safeId}/${safeEp}/${type}`;
}

export function buildWatchPath(id, ep, lang, idType) {
  return `/watch/${encodeURIComponent(id)}?ep=${encodeURIComponent(ep)}&lang=${lang}&idType=${idType}`;
}

export function buildPlayerPath(id, ep, lang, idType) {
  return `/player/${encodeURIComponent(id)}?ep=${encodeURIComponent(ep)}&lang=${lang}&idType=${idType}`;
}
