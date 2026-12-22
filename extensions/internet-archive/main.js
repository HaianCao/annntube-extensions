// Internet Archive source plugin for AnnnTube (JS runtime).
// Hooks: search(query, { limit, offset }) and resolve(url).
// Items carry optional details (uploadDate, viewCount, description, language).
// Host API: annn.http.getJson (permission "network", archive.org only).

const BASE = "https://archive.org";

function first(v) {
  return Array.isArray(v) ? v[0] : v;
}

function parseRuntime(raw) {
  const s = String(first(raw) ?? "").trim();
  if (!s) return 0;
  if (/^\d+(\.\d+)?$/.test(s)) return Number(s);
  const parts = s.split(":").map(Number);
  if (parts.some((n) => !Number.isFinite(n))) return 0;
  return parts.reduce((acc, n) => acc * 60 + n, 0);
}

function stripHtml(html) {
  return String(first(html) ?? "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    // Last, so "&amp;lt;" stays the text "&lt;" it stands for.
    .replace(/&amp;/g, "&")
    .trim();
}

function identifierFromUrl(url) {
  const m = /archive\.org\/(?:details|embed|download)\/([^/?#]+)/.exec(url);
  if (!m) throw new Error("Not an Internet Archive item link");
  return decodeURIComponent(m[1]);
}

function fileUrl(id, name) {
  const path = String(name).split("/").map(encodeURIComponent).join("/");
  return `${BASE}/download/${encodeURIComponent(id)}/${path}`;
}

async function search(query, { limit = 18, offset = 0 } = {}) {
  const rows = Math.max(1, Math.min(limit, 50));
  // archive.org pages by page number, and the app may ask from any offset
  // (16, then 12 more): read the page holding `offset`, and the next one
  // when the results run over it.
  const page = Math.floor(offset / rows) + 1;
  const skip = offset % rows;
  // Match title/subject/creator (full-text matches are mostly noise) and skip
  // TV News captures, access-restricted items and items without video files.
  const terms = String(query).replace(/[^\p{L}\p{N}\s'-]/gu, " ").trim() || "film";
  const q =
    `(title:(${terms}) OR subject:(${terms}) OR creator:(${terms})) AND mediatype:(movies) ` +
    "AND -collection:(tvarchive) AND -collection:(stream_only) AND -access-restricted-item:(true) " +
    // Only items that still have a browser-playable video file.
    'AND format:(MPEG4 OR "h.264" OR "h.264 HD" OR "512Kb MPEG4" OR "Ogg Video" OR WebM)';
  const params = [
    `q=${encodeURIComponent(q)}`,
    "fl[]=identifier",
    "fl[]=title",
    "fl[]=creator",
    "fl[]=runtime",
    "fl[]=subject",
    "fl[]=publicdate",
    "fl[]=downloads",
    "fl[]=description",
    "fl[]=language",
    "sort[]=downloads desc",
    `rows=${rows}`,
    "output=json",
  ].join("&");
  const pageDocs = async (n) => {
    const data = await annn.http.getJson(`${BASE}/advancedsearch.php?${params}&page=${n}`);
    return (data && data.response && data.response.docs) || [];
  };
  let docs = await pageDocs(page);
  if (skip > 0 && docs.length === rows) docs = docs.concat(await pageDocs(page + 1));
  docs = docs.slice(skip, skip + rows);
  return docs.map((d) => ({
    id: d.identifier,
    title: String(first(d.title) ?? d.identifier),
    url: `${BASE}/details/${encodeURIComponent(d.identifier)}`,
    thumbnail: `${BASE}/services/img/${encodeURIComponent(d.identifier)}`,
    duration: parseRuntime(d.runtime),
    uploader: first(d.creator) ? String(first(d.creator)) : null,
    tags: [].concat(d.subject ?? []).slice(0, 8).map(String),
    kind: "video",
    // Optional details: AnnnTube shows whichever of these are present.
    description: stripHtml(d.description).slice(0, 300) || null,
    uploadDate: first(d.publicdate) ? String(first(d.publicdate)) : null,
    // archive.org labels this count "Views" on item pages.
    viewCount: Number.isFinite(Number(d.downloads)) ? Number(d.downloads) : null,
    language: first(d.language) ? String(first(d.language)) : null,
  }));
}

// Playable formats, best first. The browser player handles MP4/WebM natively.
const FORMAT_RANK = ["h.264 hd", "h.264", "mpeg4", "512kb mpeg4", "webm", "ogg video"];

function pickVideo(files) {
  const playable = files.filter((f) => /\.(mp4|m4v|webm|ogv)$/i.test(f.name));
  if (playable.length === 0) return null;
  const rank = (f) => {
    const i = FORMAT_RANK.indexOf(String(f.format ?? "").toLowerCase());
    return i === -1 ? FORMAT_RANK.length : i;
  };
  return playable.sort((a, b) => rank(a) - rank(b) || Number(b.size ?? 0) - Number(a.size ?? 0))[0];
}

async function resolve(url) {
  const id = identifierFromUrl(url);
  const meta = await annn.http.getJson(`${BASE}/metadata/${encodeURIComponent(id)}`);
  if (!meta || !Array.isArray(meta.files)) throw new Error("This item was not found on the Internet Archive");
  if (String((meta.metadata || {})["access-restricted-item"]) === "true") {
    throw new Error("The Internet Archive limits access to this item (it needs an account)");
  }
  const video = pickVideo(meta.files);
  if (!video) throw new Error("This item has no video file that can be played");
  const md = meta.metadata || {};
  const subtitles = meta.files
    .filter((f) => /\.(vtt|srt)$/i.test(f.name))
    .slice(0, 10)
    .map((f) => {
      const lang = (/\.([a-z]{2,3})\.(vtt|srt)$/i.exec(f.name) || [])[1] || "und";
      return { lang, label: f.name, url: fileUrl(id, f.name) };
    });
  return {
    streamUrl: fileUrl(id, video.name),
    title: String(first(md.title) ?? id),
    thumbnail: `${BASE}/services/img/${encodeURIComponent(id)}`,
    duration: parseRuntime(video.length ?? md.runtime),
    uploader: first(md.creator) ? String(first(md.creator)) : null,
    description: stripHtml(md.description).slice(0, 5000),
    uploadDate: first(md.publicdate ?? md.addeddate) ? String(first(md.publicdate ?? md.addeddate)) : null,
    language: first(md.language) ? String(first(md.language)) : null,
    tags: [].concat(md.subject ?? []).slice(0, 15).map(String),
    subtitles,
  };
}
