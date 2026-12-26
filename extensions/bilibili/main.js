// Bilibili source for AnnnTube: search, videos like one watched, and the
// signed-in user's own recommendations, through the site's web API.
//
// yt-dlp's search is often refused by the site and gives bare links, without
// titles or pictures. There is no resolve() here, so AnnnTube plays and
// downloads with yt-dlp, which reads the videos themselves well.

const API = "https://api.bilibili.com/x";
const PAGE = 20;
/** What counts as a Short in the app when an extension sets no limit. */
const SHORT_SECONDS = 62;
/** Short clips hardly anyone watched are mostly adverts. */
const SHORT_VIEWS = 1000;
/** How long a visitor id is kept before a new one is asked for. */
const VISITOR_MS = 7 * 24 * 3600 * 1000;

/** The visitor id the site gives every browser; it answers no search without one. */
function visitor(renew) {
  const kept = renew ? null : JSON.parse(annn.storage.get("visitor") || "null");
  if (kept && Date.now() - kept.at < VISITOR_MS) return kept.id;
  const res = annn.http.getJson(`${API}/frontend/finger/spi`);
  const id = (res && res.data && res.data.b_3) || "";
  if (id) annn.storage.set("visitor", JSON.stringify({ id, at: Date.now() }));
  return id;
}

/** The `data` of an answer; the site gives its own errors with status 200. */
function read(res) {
  if (!res || res.code !== 0) throw new Error(`Bilibili: ${(res && (res.message || res.code)) || "no answer"}`);
  return res.data;
}

function get(path, referer) {
  const ask = (renew) =>
    read(annn.http.getJson(`${API}${path}`, { headers: { Referer: referer, Cookie: `buvid3=${visitor(renew)}` } }));
  try {
    return ask(false);
  } catch (e) {
    // The id may have been refused: once more with a new one.
    return ask(true);
  }
}

function plain(text) {
  return String(text || "")
    .replace(/<[^>]+>/g, "")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    // Last, so "&amp;lt;" stays the text "&lt;" it stands for.
    .replace(/&amp;/g, "&")
    .trim();
}

/** "121:9" is 121 minutes and 9 seconds; other lists give plain seconds. */
function seconds(length) {
  if (typeof length === "number") return length;
  const parts = String(length || "").split(":").map(Number);
  return parts.some((n) => !Number.isFinite(n)) ? 0 : parts.reduce((sum, n) => sum * 60 + n, 0);
}

/** A card's picture; the originals are often several MB. */
function picture(url) {
  const link = String(url || "").replace(/^(https?:)?\/\//, "https://");
  return link.startsWith("https://") ? `${link}@672w_378h_1c.jpg` : null;
}

function toItem(v) {
  const stat = v.stat || {};
  const number = (...found) => found.find((n) => Number.isFinite(n) && n >= 0) ?? null;
  return {
    title: plain(v.title),
    url: `https://www.bilibili.com/video/${v.bvid}`,
    thumbnail: picture(v.pic),
    duration: seconds(v.duration),
    uploader: v.author || (v.owner && v.owner.name) || null,
    tags: String(v.tag || "").split(",").filter(Boolean).slice(0, 8),
    description: plain(v.description || v.desc).slice(0, 300) || null,
    uploadDate: v.pubdate ? new Date(v.pubdate * 1000).toISOString() : null,
    viewCount: number(v.play, stat.view),
    likeCount: number(v.like, stat.like),
  };
}

const isVideo = (v) => Boolean(v && v.bvid && v.title);

/** Words to search for that go on from what was typed so far. */
function suggest(query, { limit = 8 } = {}) {
  const res = annn.http.getJson(`https://s.search.bilibili.com/main/suggest?main_ver=v1&term=${encodeURIComponent(query)}`);
  return ((res && res.result && res.result.tag) || []).slice(0, limit).map((t) => t.value);
}

async function search(query, { limit = 18, offset = 0, kind } = {}) {
  const words = String(query).trim();
  if (!words) return [];
  // Results come in pages of a fixed size, and the app may ask from any place.
  const found = [];
  const first = Math.floor(offset / PAGE) + 1;
  const last = Math.floor((offset + Math.max(1, limit) - 1) / PAGE) + 1;
  for (let page = first; page <= last; page++) {
    const data = get(
      `/web-interface/search/type?search_type=video&page=${page}&page_size=${PAGE}` +
        // The site's shortest range is up to 10 minutes.
        `&duration=${kind === "short" ? 1 : 0}&keyword=${encodeURIComponent(words)}`,
      "https://search.bilibili.com/",
    );
    found.push(...((data && data.result) || []));
    if (page >= ((data && data.numPages) || 0)) break;
  }
  const skip = offset - (first - 1) * PAGE;
  const items = found.slice(skip, skip + limit).filter(isVideo).map(toItem);
  return kind === "short" ? items.filter((it) => it.duration > 0 && it.duration <= SHORT_SECONDS && it.viewCount >= SHORT_VIEWS) : items;
}

async function related(url, { limit = 18, title } = {}) {
  const id = /\/video\/(?:(BV[0-9A-Za-z]+)|av(\d+))/i.exec(url);
  // An episode of a series has no such list.
  if (!id) return title ? search(title, { limit }) : [];
  const data = get(
    `/web-interface/archive/related?${id[1] ? `bvid=${id[1]}` : `aid=${id[2]}`}`,
    "https://www.bilibili.com/",
  );
  return (data || []).filter(isVideo).slice(0, limit).map(toItem);
}

/** What the site picks for the signed-in user. */
async function feed({ limit = 18, cursor, kind } = {}) {
  if (!annn.account.signedIn || kind === "short") return [];
  const page = Number(cursor) || 1;
  const data = read(
    annn.http.getJson(
      `${API}/web-interface/index/top/feed/rcmd?ps=${Math.min(limit, 30)}&fresh_idx=${page}&fresh_idx_1h=${page}&fresh_type=4`,
      { account: true, headers: { Referer: "https://www.bilibili.com/" } },
    ),
  );
  // Adverts and live rooms come between the videos.
  const items = ((data && data.item) || []).filter((v) => v.goto === "av" && isVideo(v)).map(toItem);
  return { items, cursor: items.length ? String(page + 1) : undefined };
}
