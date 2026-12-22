// PeerTube — an example JS source for AnnnTube.
//
// It shows every hook a source can have, on a site with an open API and no
// key: search, feed (Home), related (what to watch next), searchCollections
// and collection (channels and playlists), and resolve (playback), plus the
// user's settings (annn.settings), parallel requests (annn.http.requestAll)
// and URL / URLSearchParams.
//
// PeerTube is many servers ("instances"). The user picks one in the
// extension's Settings tab; every instance the extension may reach is listed
// in `domains` in manifest.json, because a script can only talk to those.
// Results stay on the chosen instance (searchTarget=local, isLocal=true), so
// every link the app gets back is on a declared domain and plays here.

const PAGE = 25; // PeerTube returns at most 100 a request; 25 keeps calls quick.

// ---------- settings ----------

function instance() {
  // The default comes from manifest.json when the user never changed it.
  return "https://" + (annn.settings.get("instance") || "video.blender.org");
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

/** Several API paths at once (up to 6 in parallel); failed ones give null. */
function apiAll(base, paths) {
  const res = annn.http.requestAll(
    paths.map((p) => ({ url: new URL(p, base).href, headers: { Accept: "application/json" } })),
  );
  return res.map((r) => {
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

/** A video of the API as an item of search(), feed(), related() and collection(). */
function toItem(base, v) {
  const channel = v.channel || {};
  return {
    id: v.uuid,
    title: v.name,
    url: v.url || abs(base, "/w/" + v.shortUUID),
    thumbnail: abs(base, v.previewPath || v.thumbnailPath),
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
    thumbnail: abs(base, p.thumbnailPath),
    uploader: p.ownerAccount && p.ownerAccount.displayName,
    kind: "playlist",
    itemCount: p.videosLength,
  };
}

function toChannelItem(base, c) {
  const avatar = (c.avatars || []).slice().sort((a, b) => b.width - a.width)[0];
  return {
    title: c.displayName,
    url: c.url,
    thumbnail: abs(base, avatar && avatar.path),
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

async function search(query, { limit = 18, offset = 0 } = {}) {
  const base = instance();
  const r = api(
    base,
    "/api/v1/search/videos",
    listParams({ search: query, start: offset, count: Math.min(limit, PAGE), searchTarget: "local", sort: "-match" }),
  );
  return (r.data || []).map((v) => toItem(base, v));
}

// Home: the instance's own picks, in the order the user chose in Settings.
// The cursor is just the next offset; no cursor ends the feed.
async function feed({ limit = 18, cursor } = {}) {
  const base = instance();
  const start = Number(cursor) || 0;
  const count = Math.min(limit, PAGE);
  const sort = annn.settings.get("feed_sort") || "-trending";
  const r = api(base, "/api/v1/videos", listParams({ start, count, sort, isLocal: "true" }));
  const items = (r.data || []).map((v) => toItem(base, v));
  const next = start + items.length;
  return { items, cursor: items.length === count && next < (r.total || 0) ? String(next) : undefined };
}

// What to watch next: videos sharing the tags of this one, and the rest of
// its channel, asked at the same time.
async function related(url, { limit = 12 } = {}) {
  const { base, id } = parseLink(url);
  const v = api(base, "/api/v1/videos/" + id);
  const tags = (v.tags || []).slice(0, 5);
  const byTags = listParams({ count: PAGE, isLocal: "true", sort: "-trending" });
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

// Channels and playlists for a search (or a Home topic), both at once.
async function searchCollections(query, { limit = 12, offset = 0 } = {}) {
  const base = instance();
  // Half a page of each, from half the offset, so no page skips or repeats any.
  const half = Math.min(Math.ceil(limit / 2), PAGE);
  const q = new URLSearchParams({ search: query, start: Math.floor(offset / 2), count: half, searchTarget: "local" });
  const [channels, playlists] = apiAll(base, ["/api/v1/search/video-channels?" + q, "/api/v1/search/video-playlists?" + q]);
  const a = ((channels && channels.data) || []).map((c) => toChannelItem(base, c));
  const b = ((playlists && playlists.data) || []).filter((p) => p.videosLength > 0).map((p) => toPlaylistItem(base, p));
  // Taken in turns, so neither kind comes only after the other.
  const items = [];
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if (a[i]) items.push(a[i]);
    if (b[i]) items.push(b[i]);
  }
  return items.slice(0, limit);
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
      thumbnail: info ? abs(base, info.thumbnailPath) : undefined,
      itemCount: info && info.videosLength,
      // A playlist entry wraps its video; a removed video comes back as null.
      items: (videos.data || []).filter((e) => e.video).map((e) => toItem(base, e.video)),
    };
  }
  const kind = link.type === "account" ? "accounts" : "video-channels";
  page.set("sort", "-publishedAt");
  const [info, videos] = apiAll(base, ["/api/v1/" + kind + "/" + link.id, "/api/v1/" + kind + "/" + link.id + "/videos?" + page]);
  if (!videos) throw new Error("Could not load the channel");
  const banner = info && (info.banners || []).slice().sort((a, b) => b.width - a.width)[0];
  return {
    title: info && info.displayName,
    description: info && info.description,
    thumbnail: banner ? abs(base, banner.path) : undefined,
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
