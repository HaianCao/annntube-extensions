// Dailymotion source for AnnnTube: search, channels and videos like one watched,
// through the site's public API (https://developers.dailymotion.com/).
//
// There is no resolve() here, so AnnnTube plays and downloads with yt-dlp.

const API = "https://api.dailymotion.com";
const FIELDS = "id,title,duration,thumbnail_480_url,owner.screenname,owner.id,tags,description,created_time,views_total,likes_total";
// The API's own limits.
const MAX_LIMIT = 100;
const MAX_RESULTS = 1000;

function text(html) {
  return String(html || "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    // Last, so "&amp;lt;" stays the text "&lt;" it stands for.
    .replace(/&amp;/g, "&")
    .trim();
}

/** A channel's link by its id, as the manifest's channel_url_rules make it for a video played. */
const channelUrl = (id) => `https://www.dailymotion.com/${id}`;

function toItem(v) {
  return {
    title: text(v.title),
    url: `https://www.dailymotion.com/video/${v.id}`,
    thumbnail: v.thumbnail_480_url || null,
    duration: v.duration || 0,
    uploader: v["owner.screenname"] || null,
    tags: (v.tags || []).slice(0, 8),
    kind: "video",
    description: text(v.description).slice(0, 300) || null,
    uploadDate: v.created_time ? new Date(v.created_time * 1000).toISOString() : null,
    viewCount: v.views_total,
    likeCount: v.likes_total,
    channelUrl: v["owner.id"] ? channelUrl(v["owner.id"]) : null,
  };
}

function list(path, limit, page = 1) {
  const res = annn.http.getJson(`${API}${path}${path.includes("?") ? "&" : "?"}fields=${FIELDS}&limit=${limit}&page=${page}`);
  return ((res && res.list) || []).filter((v) => v.id && v.title);
}

/** `limit` videos of the list at `path`, from `offset`. */
function listFrom(path, limit, offset) {
  if (offset >= MAX_RESULTS) return [];
  const size = Math.max(1, Math.min(limit, MAX_LIMIT));
  // The API pages by number, and the app may ask from any place: the page
  // holding `offset`, and the next when the results run over it.
  const page = Math.floor(offset / size) + 1;
  const skip = offset % size;
  let found = list(path, size, page);
  if (skip > 0 && found.length === size) found = found.concat(list(path, size, page + 1));
  return found.slice(skip, skip + size).map(toItem);
}

async function search(query, { limit = 18, offset = 0 } = {}) {
  const words = String(query).trim();
  return words ? listFrom(`/videos?search=${encodeURIComponent(words)}`, limit, offset) : [];
}

/** A channel: dailymotion.com/<name or id>. */
async function collection(url, { limit = 24, offset = 0 } = {}) {
  const name = /^\/([\w.-]+)\/?$/.exec(new URL(url).pathname);
  if (!name) throw new Error("Not a link of a Dailymotion channel");
  const user = `/user/${name[1]}`;
  const by = annn.http.getJson(`${API}${user}?fields=id,screenname,description,avatar_240_url,videos_total`);
  return {
    title: by.screenname || name[1],
    channelUrl: by.id ? channelUrl(by.id) : undefined,
    description: text(by.description) || null,
    thumbnail: by.avatar_240_url || null,
    itemCount: by.videos_total || undefined,
    items: listFrom(`${user}/videos?sort=recent`, limit, offset),
  };
}

async function related(url, { limit = 18, title } = {}) {
  const id = /(?:\/video\/|dai\.ly\/)([0-9a-z]+)/i.exec(url);
  const found = id ? list(`/video/${id[1]}/related`, Math.max(1, Math.min(limit, MAX_LIMIT))) : [];
  return found.length || !title ? found.map(toItem) : search(title, { limit });
}
