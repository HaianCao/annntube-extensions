// NASA — videos of the NASA Image and Video Library, for AnnnTube (JS runtime).
// Its open API needs no key: https://images.nasa.gov/docs/images.nasa.gov_api_docs.pdf

const API = "https://images-api.nasa.gov/search";
const FILES = "https://images-assets.nasa.gov/video/";
const PAGE = 50;
// What Home goes on with after the newest videos.
const HOME_TOPICS = ["artemis", "earth from space", "mars", "spacewalk", "rocket launch", "hubble", "webb telescope", "apollo", "astronaut", "aeronautics"];

const itemUrl = (id) => "https://images.nasa.gov/details/" + encodeURIComponent(id);

/** The page of a NASA center ("JPL"), the library's channels. */
const centerUrl = (center) => "https://images.nasa.gov/search?" + new URLSearchParams({ center, media: "video" });

/** The id in a link of the library: images.nasa.gov/details/<id>, or the older details-<id>.html. */
function idFrom(url) {
  const m = /\/details[/-]([^/?#]+)/.exec(new URL(url).pathname);
  if (!m) throw new Error("Not a link of the NASA Image and Video Library");
  return decodeURIComponent(m[1]).replace(/\.html$/, "");
}

/** Addresses in the library have spaces and are given as http. */
function fileUrl(href) {
  return encodeURI(decodeURI(href)).replace(/^http:/, "https:").replace(/#/g, "%23");
}

function toItem(entry) {
  const d = entry.data[0];
  const pictures = (entry.links || []).filter((l) => l.render === "image");
  const small = pictures.find((l) => /~medium\.jpg$/.test(l.href)) || pictures[0];
  return {
    id: d.nasa_id,
    title: d.title || d.nasa_id,
    url: itemUrl(d.nasa_id),
    thumbnail: small && fileUrl(small.href),
    uploader: d.center ? "NASA " + d.center : "NASA",
    channelUrl: d.center && centerUrl(d.center),
    tags: (d.keywords || []).slice(0, 8),
    kind: "video",
    description: d.description,
    uploadDate: (d.date_created || "").slice(0, 10) || undefined,
  };
}

/** `count` videos from `start`, and how many there are. */
function list(params, start, count) {
  const get = (page) => {
    const p = new URLSearchParams({ ...params, media_type: "video", page: String(page), page_size: String(PAGE) });
    return annn.http.getJson(API + "?" + p).collection;
  };
  const first = Math.floor(start / PAGE) + 1;
  const from = start % PAGE;
  const c = get(first);
  const total = (c.metadata && c.metadata.total_hits) || 0;
  let items = c.items || [];
  if (from + count > PAGE && first * PAGE < total) items = items.concat(get(first + 1).items || []);
  return { total, items: items.filter((e) => e.data && e.data[0]).slice(from, from + count).map(toItem) };
}

async function search(query, { limit = 18, offset = 0 } = {}) {
  return list({ q: query }, offset, limit).items;
}

/** A center's videos. The library does not sort by date: those of this year and the last come first, then the others. */
async function collection(url, { limit = 24, offset = 0 } = {}) {
  const center = new URL(url).searchParams.get("center");
  if (!center) throw new Error("Not a link of a NASA center's videos");
  const recent = new Date().getFullYear() - 1;
  const now = list({ center, year_start: String(recent) }, offset, limit);
  let items = now.items;
  if (items.length < limit) {
    const old = list({ center, year_end: String(recent - 1) }, Math.max(0, offset - now.total), limit - items.length);
    items = items.concat(old.items);
  }
  if (offset === 0) items.sort((a, b) => String(b.uploadDate || "").localeCompare(String(a.uploadDate || "")));
  return { title: "NASA " + center, items };
}

// Home: this year's and last year's videos, then one topic after another.
// The cursor: which of them, and how many of it were shown.
async function feed({ limit = 18, cursor } = {}) {
  let [part, start] = String(cursor || "0:0").split(":").map(Number);
  const params = part === 0 ? { year_start: String(new Date().getFullYear() - 1) } : { q: HOME_TOPICS[part - 1] };
  const { items, total } = list(params, start, limit);
  start += limit;
  if (start >= Math.min(total, 60)) {
    part += 1;
    start = 0;
  }
  return { items, cursor: part <= HOME_TOPICS.length ? part + ":" + start : undefined };
}

function info(id) {
  const c = annn.http.getJson(API + "?" + new URLSearchParams({ nasa_id: id })).collection;
  const entry = (c.items || [])[0];
  if (!entry) throw new Error("This video is not in NASA's library");
  return toItem(entry);
}

async function related(url, { limit = 12 } = {}) {
  const here = info(idFrom(url));
  const out = [];
  // Its first keywords, as each alone finds more than all together.
  for (const word of here.tags.slice(0, 2)) {
    for (const it of list({ keywords: word }, 0, limit + 1).items) {
      if (it.id !== here.id && !out.some((x) => x.id === it.id)) out.push(it);
    }
    if (out.length >= limit) break;
  }
  return out.slice(0, limit);
}

/** "0:01:20", "80.5 s" → seconds. */
function seconds(text) {
  const s = String(text || "").replace(/\s*s$/, "");
  const n = s.split(":").reduce((sum, part) => sum * 60 + Number(part), 0);
  return Number.isFinite(n) ? n : 0;
}

async function resolve(url) {
  const id = idFrom(url);
  const folder = FILES + encodeURIComponent(id) + "/";
  const [files, meta] = annn.http.requestAll([folder + "collection.json", folder + "metadata.json"]);
  if (files.status !== 200) throw new Error("This video is not in NASA's library");
  const all = JSON.parse(files.body);
  // "orig" is the camera's own file, often gigabytes: only when there is no other.
  const streamUrl = ["~large", "~medium", "~orig", "~small", "~mobile"].map((size) => all.find((f) => f.endsWith(size + ".mp4"))).find(Boolean);
  if (!streamUrl) throw new Error("This item has no video file that can be played");
  let facts = {};
  try {
    facts = JSON.parse(meta.body);
  } catch (_) {
    annn.log("no metadata for", id);
  }
  const captions = all.find((f) => /\.vtt$/i.test(f)) || all.find((f) => /\.srt$/i.test(f));
  return {
    ...info(id),
    streamUrl: fileUrl(streamUrl),
    duration: seconds(facts["QuickTime:Duration"] || facts["Composite:Duration"]),
    subtitles: captions ? [{ lang: "en", label: "English", url: fileUrl(captions) }] : [],
  };
}
