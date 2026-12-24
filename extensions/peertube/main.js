// PeerTube — a JS source for AnnnTube, and the example to start your own from.
//
// It shows every hook a source can have, on a site with an open API and no
// key: search, feed (Home), related (what to watch next), searchCollections
// and collection (channels and playlists), and resolve (playback), plus the
// user's settings (annn.settings), parallel requests (annn.http.requestAll)
// and URL / URLSearchParams.
//
// PeerTube is many servers ("instances"). Search and Home ask all of those
// below, or the one the user picks in the extension's Settings tab (diode.zone
// only there: it often answers too late to wait for). Every instance is also
// listed in `domains` in manifest.json, because a script can only talk to
// those. Results stay on the instance asked (searchTarget=local, isLocal=true),
// so every link the app gets back is on a declared domain and plays here.

const INSTANCES = ["makertube.net", "tilvids.com", "video.blender.org", "video.infosec.exchange"];

const WAIT_MS = 6000; // One slow instance does not hold up the others for longer.
const PAGE = 25; // PeerTube returns at most 100 a request; 25 keeps calls quick.

// ---------- settings ----------

/** The instances to ask, as URLs: all, or the one picked in Settings. */
function instances() {
  // The default comes from manifest.json when the user never changed it.
  const picked = annn.settings.get("instance") || "all";
  return (picked === "all" ? INSTANCES : [picked]).map((host) => "https://" + host);
}

/** Query parameters every listing shares: hide NSFW unless the user allows it. */
function listParams(extra) {
  const p = new URLSearchParams(extra);
  if (annn.settings.get("show_nsfw") !== true) p.set("nsfw", "false");
  return p;
}

// ---------- requests ----------

/** GET a JSON API path on `base` (an instance URL), throwing on HTTP errors. */
function api(base, path, params) {
  const u = new URL(path, base);
  if (params) u.search = params.toString();
  return annn.http.getJson(u.href, { headers: { Accept: "application/json" } });
}

/** Several API paths of one instance at once; failed ones give null. */
function apiAll(base, paths) {
  return getAll(paths.map((p) => new URL(p, base).href));
}

/** Several addresses at once (up to 6 in parallel); failed ones give null, and
 * so do those that take longer than `timeoutMs`. */
function getAll(urls, timeoutMs) {
  return annn.http.requestAll(urls.map((url) => ({ url, timeoutMs, headers: { Accept: "application/json" } }))).map((r) => {
    if (r.status < 200 || r.status >= 300) {
      annn.log("request failed", r.status, r.error || "");
      return null;
    }
    try {
      return JSON.parse(r.body);
    } catch (_) {
      return null;
    }
  });
}

// ---------- PeerTube objects → AnnnTube items ----------

function abs(base, path) {
  return path ? new URL(path, base).href : undefined;
}

/** The address of the largest picture up to `width`. Newer servers list every
 * size with a `fileUrl`; older ones give one `path`. */
function picture(base, list, width, path) {
  const all = (list || []).filter((p) => p.fileUrl || p.path).sort((a, b) => a.width - b.width);
  const best = all.filter((p) => p.width <= width).pop() || all[0];
  return best ? best.fileUrl || abs(base, best.path) : abs(base, path);
}

/** Pictures about as wide as a card on a sharp screen: 1280 ones take four
 * times the memory. Some servers add a square one for podcasts. */
function thumbnail(base, v) {
  const wide = (v.thumbnails || []).filter((p) => !(p.width <= p.height));
  return picture(base, wide.length ? wide : v.thumbnails, 900, v.previewPath || v.thumbnailPath);
}

/** A video of the API as an item of search(), feed(), related() and collection(). */
function toItem(base, v) {
  const channel = v.channel || {};
  return {
    id: v.uuid,
    title: v.name,
    url: v.url || abs(base, "/w/" + v.shortUUID),
    thumbnail: thumbnail(base, v),
    duration: v.duration || 0,
    uploader: channel.displayName || (v.account && v.account.displayName),
    tags: v.tags || [],
    // PeerTube has no Shorts; say so, so the app does not guess by length.
    kind: "video",
    // Details shown on cards and the watch page.
    description: v.truncatedDescription || v.description || undefined,
    uploadDate: (v.originallyPublishedAt || v.publishedAt || "").slice(0, 10) || undefined,
    viewCount: v.views,
    likeCount: v.likes,
    commentCount: v.comments,
    channelUrl: channel.url,
    language: v.language && v.language.id ? v.language.id : undefined,
    liveStatus: v.isLive ? "is_live" : undefined,
  };
}

function toPlaylistItem(base, p) {
  return {
    title: p.displayName,
    url: p.url,
    thumbnail: thumbnail(base, p),
    uploader: p.ownerAccount && p.ownerAccount.displayName,
    kind: "playlist",
    itemCount: p.videosLength,
  };
}

function toChannelItem(base, c) {
  return {
    title: c.displayName,
    url: c.url,
    thumbnail: picture(base, c.avatars, 600),
    kind: "channel",
    channelFollowers: c.followersCount,
  };
}

/** What a link of this source is: a video, a channel or a playlist. */
function parseLink(url) {
  const u = new URL(url);
  const base = u.origin;
  const path = u.pathname;
  let m;
  if ((m = path.match(/^\/(?:w|videos\/watch)\/([^/]+)$/))) return { base, type: "video", id: m[1] };
  if ((m = path.match(/^\/(?:w\/p|videos\/watch\/playlist|video-playlists)\/([^/]+)$/))) return { base, type: "playlist", id: m[1] };
  if ((m = path.match(/^\/(?:c|video-channels)\/([^/]+)/))) return { base, type: "channel", id: m[1] };
  if ((m = path.match(/^\/(?:a|accounts)\/([^/]+)/))) return { base, type: "account", id: m[1] };
  throw new Error("Not a PeerTube video, channel or playlist link: " + url);
}

// ---------- hooks ----------

/** The same path on every instance asked: [{ base, data, total }]. An instance
 * that is down or slow is left out; only when all are is it an error. */
function askInstances(path) {
  const bases = instances();
  const answers = getAll(bases.map((base) => base + path), WAIT_MS)
    .map((r, i) => r && { base: bases[i], data: r.data || [], total: r.total || 0 })
    .filter(Boolean);
  if (answers.length === 0) throw new Error("The PeerTube servers did not answer");
  return answers;
}

/** One of each list in turn, so no instance fills the page. */
function inTurns(lists) {
  const out = [];
  for (let i = 0; i < Math.max(0, ...lists.map((l) => l.length)); i++) {
    for (const l of lists) if (l[i]) out.push(l[i]);
  }
  return out;
}

/** How many to ask each instance for, and from where, for a page of all. */
function share(limit, offset) {
  const n = instances().length;
  return { count: Math.min(Math.ceil(limit / n), PAGE), start: Math.ceil(offset / n) };
}

async function search(query, { limit = 18, offset = 0 } = {}) {
  const found = askInstances(
    "/api/v1/search/videos?" + listParams({ search: query, ...share(limit, offset), searchTarget: "local", sort: "-match" }),
  );
  return inTurns(found.map((r) => r.data.map((v) => toItem(r.base, v)))).slice(0, limit);
}

// Home: the instances' own picks, in the order the user chose in Settings.
// The cursor is just the next start on each instance; no cursor ends the feed.
async function feed({ limit = 18, cursor } = {}) {
  const start = Number(cursor) || 0;
  const { count } = share(limit, 0);
  const sort = annn.settings.get("feed_sort") || "-hot";
  const found = askInstances("/api/v1/videos?" + listParams({ start, count, sort, isLocal: "true" }));
  const items = inTurns(found.map((r) => r.data.map((v) => toItem(r.base, v))));
  const more = found.some((r) => start + count < r.total);
  return { items, cursor: more ? String(start + count) : undefined };
}

// What to watch next: videos sharing the tags of this one, and the rest of
// its channel, asked at the same time.
async function related(url, { limit = 12 } = {}) {
  const { base, id } = parseLink(url);
  const v = api(base, "/api/v1/videos/" + id);
  const tags = (v.tags || []).slice(0, 5);
  const byTags = listParams({ count: PAGE, isLocal: "true", sort: "-hot" });
  for (const t of tags) byTags.append("tagsOneOf", t);
  const paths = ["/api/v1/videos?" + byTags];
  if (v.channel && v.channel.name) {
    paths.push("/api/v1/video-channels/" + encodeURIComponent(v.channel.name + "@" + v.channel.host) + "/videos?" + listParams({ count: PAGE, sort: "-publishedAt" }));
  }
  const seen = new Set([v.uuid]);
  const out = [];
  for (const page of apiAll(base, tags.length ? paths : paths.slice(1))) {
    for (const x of (page && page.data) || []) {
      if (seen.has(x.uuid)) continue;
      seen.add(x.uuid);
      out.push(toItem(base, x));
    }
  }
  return out.slice(0, limit);
}

// Channels and playlists for a search (or a Home topic), all at once.
async function searchCollections(query, { limit = 12, offset = 0 } = {}) {
  const bases = instances();
  // Half a page of each, from half the offset, so no page skips or repeats any.
  const q = new URLSearchParams({ search: query, ...share(Math.ceil(limit / 2), Math.floor(offset / 2)), searchTarget: "local" });
  const kinds = ["video-channels", "video-playlists"];
  const found = getAll(kinds.flatMap((k) => bases.map((b) => b + "/api/v1/search/" + k + "?" + q)), WAIT_MS);
  const channels = found.slice(0, bases.length);
  const playlists = found.slice(bases.length);
  return inTurns([
    inTurns(channels.map((r, i) => ((r && r.data) || []).map((c) => toChannelItem(bases[i], c)))),
    inTurns(playlists.map((r, i) => ((r && r.data) || []).filter((p) => p.videosLength > 0).map((p) => toPlaylistItem(bases[i], p)))),
  ]).slice(0, limit);
}

// A channel's or playlist's videos, `limit` from `offset`, with its name and
// picture on the first page.
async function collection(url, { limit = 24, offset = 0 } = {}) {
  const link = parseLink(url);
  const { base } = link;
  const page = listParams({ start: offset, count: Math.min(limit, PAGE) });
  if (link.type === "playlist") {
    const [info, videos] = apiAll(base, ["/api/v1/video-playlists/" + link.id, "/api/v1/video-playlists/" + link.id + "/videos?" + page]);
    if (!videos) throw new Error("Could not load the playlist");
    return {
      title: info && info.displayName,
      description: info && info.description,
      thumbnail: info ? thumbnail(base, info) : undefined,
      itemCount: info && info.videosLength,
      // A playlist entry wraps its video; a removed video comes back as null.
      items: (videos.data || []).filter((e) => e.video).map((e) => toItem(base, e.video)),
    };
  }
  const kind = link.type === "account" ? "accounts" : "video-channels";
  page.set("sort", "-publishedAt");
  const [info, videos] = apiAll(base, ["/api/v1/" + kind + "/" + link.id, "/api/v1/" + kind + "/" + link.id + "/videos?" + page]);
  if (!videos) throw new Error("Could not load the channel");
  return {
    title: info && info.displayName,
    description: info && info.description,
    thumbnail: info ? picture(base, info.banners, 1920) : undefined,
    itemCount: videos.total,
    items: (videos.data || []).map((v) => toItem(base, v)),
  };
}

/** The highest resolution not above what the user allows. */
function pickByQuality(list, resolutionOf) {
  const cap = Number(annn.settings.get("max_quality")) || Infinity;
  const usable = list.filter((f) => resolutionOf(f) > 0);
  const fit = usable.filter((f) => resolutionOf(f) <= cap);
  const pool = fit.length ? fit : usable;
  return pool.sort((a, b) => resolutionOf(b) - resolutionOf(a))[0];
}

async function resolve(url) {
  const { base, id } = parseLink(url);
  const [v, captions] = apiAll(base, ["/api/v1/videos/" + id, "/api/v1/videos/" + id + "/captions"]);
  if (!v) throw new Error("Could not load the video");
  // Plain files (one per resolution, sound included) when the instance has
  // them, else its HLS stream, which the player switches by itself.
  const file = pickByQuality(v.files || [], (f) => f.resolution && f.resolution.id);
  const hls = (v.streamingPlaylists || [])[0];
  const streamUrl = file ? file.fileUrl : hls && hls.playlistUrl;
  if (!streamUrl) throw new Error("This video has no playable file yet");
  const item = toItem(base, v);
  return {
    // The same title, picture, channel and counts as in lists...
    ...item,
    streamUrl,
    // ...and the full description, not the snippet of a list.
    description: v.description || item.description,
    width: file && file.width,
    height: file && file.height,
    subtitles: ((captions && captions.data) || []).map((c) => ({
      lang: c.language.id,
      label: c.language.label,
      url: c.fileUrl || abs(base, c.captionPath),
    })),
  };
}
