// Audius — music its makers put up themselves, for AnnnTube (JS runtime).
//
// Everything comes from the open API: https://docs.audius.co/api. It has no
// key; an app says its name in `app_name`.

const API = "https://api.audius.co/v1";
const CONTENT = "https://creatornode.audius.co"; // Audius's own server of pictures and sound.
const SITE = "https://audius.co";
const APP = "AnnnTube";
const MOST = 100; // What the API gives at most in one answer.

const address = (path, params) => `${API}${path}?${new URLSearchParams({ ...params, app_name: APP })}`;

function api(path, params) {
  return annn.http.getJson(address(path, params)).data;
}

/** Without the tracks only some may hear: paid ones, and those for followers. */
const open = (list) => (list || []).filter((t) => t && t.permalink && t.is_streamable && !t.is_stream_gated && !t.is_delete);

/** A file has the same path on every server. The API names one at random, and
 * one in ten of those does not answer; Audius's own has them all. */
const fromAudius = (url) => url.replace(/^https?:\/\/[^/]+(?=\/(content|tracks)\/)/, CONTENT);

function picture(p) {
  const url = p && (p["480x480"] || p["1000x1000"] || p["150x150"]);
  return url ? fromAudius(url) : undefined;
}

function toItem(t) {
  const by = t.user || {};
  return {
    id: t.id,
    title: t.title,
    url: SITE + t.permalink,
    thumbnail: picture(t.artwork),
    duration: t.duration || 0,
    uploader: by.name,
    channelUrl: by.handle ? `${SITE}/${by.handle}` : undefined,
    tags: [t.genre, ...String(t.tags || "").split(",")].map((x) => (x || "").trim()).filter(Boolean).slice(0, 8),
    kind: "video",
    description: t.description || undefined,
    uploadDate: (t.release_date || t.created_at || "").slice(0, 10) || undefined,
    viewCount: t.play_count,
    likeCount: t.favorite_count,
    commentCount: t.comment_count,
  };
}

function toList(p) {
  return {
    title: p.playlist_name,
    url: SITE + p.permalink,
    thumbnail: picture(p.artwork),
    uploader: p.user && p.user.name,
    kind: "playlist",
    itemCount: p.track_count,
  };
}

function toArtist(u) {
  return {
    title: u.name,
    url: `${SITE}/${u.handle}`,
    thumbnail: picture(u.profile_picture),
    kind: "channel",
    itemCount: u.track_count,
    channelFollowers: u.follower_count,
  };
}

/** What a link leads to: a track, a list (`playlist_name`) or an artist (`handle`). */
function lookUp(url) {
  const u = new URL(url);
  // The API answers with one thing, or a list of one.
  const found = api("/resolve", { url: SITE + u.pathname.replace(/\/$/, "") });
  const one = Array.isArray(found) ? found[0] : found;
  if (!one) throw new Error("Nothing on Audius has this link");
  return one;
}

async function search(query, { limit = 18, offset = 0 } = {}) {
  return open(api("/tracks/search", { query, limit: Math.min(limit, MOST), offset })).map(toItem);
}

async function searchCollections(query, { limit = 12, offset = 0 } = {}) {
  // Half a page of each, from half the offset, so no page skips or repeats any.
  const half = { query, limit: Math.ceil(limit / 2), offset: Math.floor(offset / 2) };
  const [lists, artists] = annn.http
    .requestAll([{ url: address("/playlists/search", half) }, { url: address("/users/search", half) }])
    .map((r) => (r.status === 200 ? JSON.parse(r.body).data || [] : []));
  const some = artists.filter((u) => u.track_count > 0).map(toArtist);
  const others = lists.filter((p) => p.permalink && p.track_count > 0 && !p.is_stream_gated).map(toList);
  const out = [];
  for (let i = 0; i < Math.max(some.length, others.length); i++) out.push(...[some[i], others[i]].filter(Boolean));
  return out.slice(0, limit);
}

// Home: what is played most now, of the kind picked in Settings. The cursor is
// how many tracks were gone through.
async function feed({ limit = 18, cursor } = {}) {
  const offset = Number(cursor) || 0;
  const genre = annn.settings.get("genre");
  const time = annn.settings.get("time") || "week";
  const found = api("/tracks/trending", { time, limit, offset, ...(genre && genre !== "all" ? { genre } : {}) }) || [];
  const next = offset + limit;
  return { items: open(found).map(toItem), cursor: found.length === limit && next < 500 ? String(next) : undefined };
}

/** More of the same artist, then what is played most of the same kind. */
async function related(url, { limit = 12 } = {}) {
  const t = lookUp(url);
  if (!t.user) return [];
  const [own, kind] = annn.http
    .requestAll([
      { url: address(`/users/${t.user.id}/tracks`, { limit, sort: "plays" }) },
      { url: address("/tracks/trending", { time: "month", limit, ...(t.genre ? { genre: t.genre } : {}) }) },
    ])
    .map((r) => (r.status === 200 ? open(JSON.parse(r.body).data) : []));
  const seen = new Set([t.id]);
  return [...own.filter((x) => x.id !== t.id).slice(0, Math.ceil(limit / 2)), ...kind]
    .filter((x) => !seen.has(x.id) && seen.add(x.id))
    .slice(0, limit)
    .map(toItem);
}

async function collection(url, { limit = 24, offset = 0 } = {}) {
  const c = lookUp(url);
  if (c.playlist_name) {
    const tracks = open(api(`/playlists/${c.id}/tracks`));
    return { ...toList(c), description: c.description, itemCount: tracks.length, items: tracks.slice(offset, offset + limit).map(toItem) };
  }
  if (!c.handle) throw new Error("Not a link of an artist or a playlist");
  const items = open(api(`/users/${c.id}/tracks`, { limit: Math.min(limit, MOST), offset, sort: "date" })).map(toItem);
  return { ...toArtist(c), description: c.bio, items };
}

async function resolve(url) {
  const t = lookUp(url);
  if (!t.permalink || t.playlist_name) throw new Error("Not a link of a track");
  if (open([t]).length === 0) throw new Error("This track is only for those who paid for it or follow the artist");
  // The second leads to the same file, a second or two later on every seek.
  const file = t.stream && t.stream.url;
  return { ...toItem(t), streamUrl: file ? fromAudius(file) : address(`/tracks/${t.id}/stream`) };
}
