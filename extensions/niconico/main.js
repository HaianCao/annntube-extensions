// Niconico source for AnnnTube: search through the site's own search API.
//
// yt-dlp reads Niconico's search page, which stopped working when the page
// changed; the API below is documented and meant for other programs:
// https://site.nicovideo.jp/search-api-docs/snapshot (its data is a day old
// at most). There is no resolve() here, so AnnnTube plays and downloads with
// yt-dlp, which still reads the videos themselves.

const API = "https://snapshot.search.nicovideo.jp/api/v2/snapshot/video/contents/search";
const FIELDS = "contentId,title,description,tags,lengthSeconds,startTime,thumbnailUrl,viewCounter,likeCounter,commentCounter";
// The API's own limits.
const MAX_LIMIT = 100;
const MAX_OFFSET = 100000;

/** The API writes some signs of a text as HTML codes ("&quot;"). */
function decode(text) {
  return String(text || "")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    // Last, so "&amp;lt;" stays the text "&lt;" it stands for.
    .replace(/&amp;/g, "&")
    .trim();
}

/** A description is HTML. */
function plainText(html) {
  return decode(
    String(html || "")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<[^>]+>/g, ""),
  );
}

/** The large picture; videos of older years ("…/9/9") have only the small one. */
function thumbnail(url) {
  return /\/\d+\.\d+$/.test(url || "") ? url + ".L" : url || null;
}

async function search(query, { limit = 18, offset = 0 } = {}) {
  // A leading "-" excludes a word and quotes must be in pairs; what a user
  // types is only words.
  const words = String(query).replace(/["\\]/g, " ").replace(/(^|\s)-+/g, "$1").trim();
  if (!words || offset > MAX_OFFSET) return [];
  const params = {
    q: words,
    targets: "title,tags",
    fields: FIELDS,
    _sort: "-viewCounter",
    _offset: offset,
    _limit: Math.max(1, Math.min(limit, MAX_LIMIT)),
    _context: "annntube",
  };
  const qs = Object.keys(params).map((k) => `${k}=${encodeURIComponent(params[k])}`);
  const res = annn.http.getJson(`${API}?${qs.join("&")}`);
  return ((res && res.data) || []).map((v) => ({
    title: decode(v.title),
    url: "https://www.nicovideo.jp/watch/" + v.contentId,
    thumbnail: thumbnail(v.thumbnailUrl),
    duration: v.lengthSeconds || 0,
    tags: String(v.tags || "").split(" ").filter(Boolean).slice(0, 8),
    kind: "video",
    description: plainText(v.description).slice(0, 300) || null,
    uploadDate: v.startTime || null,
    viewCount: v.viewCounter,
    likeCount: v.likeCounter,
    commentCount: v.commentCounter,
  }));
}
