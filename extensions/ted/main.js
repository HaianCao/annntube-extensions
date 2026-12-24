// TED — talks from ted.com, for AnnnTube (JS runtime).
//
// Only the site's public pages are read: the newest talks, the page of each
// topic, playlists and talks. Each carries its data as JSON (__NEXT_DATA__).
// TED has no search that programs may use, so search() finds the topics a
// query names and looks through their talks and the newest ones, and tries the
// query as the name of a speaker.

const BASE = "https://www.ted.com";
const TOPICS_KEPT_MS = 7 * 24 * 3600 * 1000;
// What Home goes on with after the newest talks.
const HOME_TOPICS = ["science", "technology", "psychology", "design", "nature", "business", "creativity", "health", "space", "music", "education", "history"];
const SMALL_WORDS = new Set(["the", "and", "for", "with", "how", "what", "why", "are", "you", "your", "from", "about", "ted", "talk", "talks", "video", "videos"]);

// ---------- pages ----------

/** The data of a page of the site, or null when there is none. */
function dataOf(res) {
  if (res.status < 200 || res.status >= 300) return null;
  const m = /<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/.exec(res.body);
  try {
    return m && JSON.parse(m[1]).props.pageProps;
  } catch (_) {
    return null;
  }
}

/** Several pages at once, in the order asked. */
function pages(paths) {
  const res = annn.http.requestAll(paths.map((p) => BASE + p));
  if (res.length > 0 && res.every((r) => !r.status)) throw new Error("Could not reach ted.com");
  return res.map(dataOf);
}

const topicPath = (slug) => "/topics/" + slug;

// ---------- items ----------

/** The widest picture of a list of them, as a small one for cards. */
function picture(set, width) {
  const list = set || [];
  const img = list.find((i) => i.aspectRatioName === "16x9") || list[0];
  return img ? img.url + "?w=" + width : undefined;
}

function toItem(v) {
  return {
    id: String(v.id),
    title: v.title.trim(),
    url: BASE + "/talks/" + v.slug,
    thumbnail: picture(v.primaryImageSet, 640),
    duration: v.duration || 0,
    uploader: v.presenterDisplayName || "TED",
    tags: ((v.topics && v.topics.nodes) || []).map((t) => t.name).slice(0, 8),
    kind: "video",
    uploadDate: (v.publishedAt || "").slice(0, 10) || undefined,
    viewCount: v.viewedCount || undefined,
  };
}

function toPlaylist(p) {
  return {
    title: p.title,
    url: BASE + "/playlists/" + p.id + "/" + p.slug,
    thumbnail: picture(p.primaryImageSet, 640),
    uploader: p.author || "TED",
    kind: "playlist",
    itemCount: p.videos && p.videos.totalCount,
  };
}

function unique(items) {
  const seen = new Set();
  return items.filter((it) => !seen.has(it.url) && seen.add(it.url));
}

// ---------- topics ----------

function wordsOf(text) {
  return String(text).toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2 && !SMALL_WORDS.has(w));
}

/** Every topic of the site: [name, slug]. Read once a week. */
function allTopics() {
  try {
    const kept = JSON.parse(annn.storage.get("topics") || "null");
    if (kept && Date.now() - kept.at < TOPICS_KEPT_MS) return kept.list;
  } catch (_) {
    // Read again below.
  }
  const [page] = pages([topicPath("science")]);
  const list = ((page && page.topicsList) || []).map((t) => [t.name.trim().toLowerCase(), t.slug]);
  if (list.length > 0) annn.storage.set("topics", JSON.stringify({ at: Date.now(), list }));
  return list;
}

const sameWord = (a, b) => a === b || a + "s" === b || b + "s" === a;

/** The topics a query names, the closest first. */
function topicsFor(query, max) {
  const words = wordsOf(query);
  const whole = String(query).trim().toLowerCase();
  return allTopics()
    .map(([name, slug]) => {
      const parts = wordsOf(name);
      const met = parts.filter((p) => words.some((w) => sameWord(w, p))).length;
      // All of a topic's name has to be in the query: "climate change", not "change".
      const all = parts.length > 0 && met === parts.length;
      return { slug, score: name === whole ? 100 : all ? met : 0 };
    })
    .filter((t) => t.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, max)
    .map((t) => t.slug);
}

// ---------- hooks ----------

/** The page a speaker of this name would have, for two to four words. */
function speakerPath(query) {
  const name = String(query).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  return name.length >= 2 && name.length <= 4 ? "/speakers/" + name.join("_") : null;
}

async function search(query, { limit = 18, offset = 0 } = {}) {
  const words = wordsOf(query);
  const speaker = speakerPath(query);
  const found = pages(["/talks", ...topicsFor(query, 3).map(topicPath), ...(speaker ? [speaker] : [])]);
  const last = speaker ? found.pop() : null;
  const person = last && last.state && last.state.speaker;
  const theirs = ((person && person.talks) || []).map(toItem);
  const newest = ((found[0] && found[0].initialNewest) || []).map(toItem);
  const ofTopics = found.slice(1).flatMap((p) => ((p && p.talks) || []).map(toItem));
  const hits = (it) => {
    const has = wordsOf(it.title + " " + it.uploader);
    return words.filter((w) => has.some((h) => sameWord(h, w))).length;
  };
  // Talks with all the words in their title or speaker, then those of the
  // topics, the ones with some of the words first.
  const named = unique([...newest, ...ofTopics]).filter((it) => words.length > 0 && hits(it) === words.length);
  const rest = ofTopics.map((it) => ({ it, n: hits(it) })).sort((a, b) => b.n - a.n).map((x) => x.it);
  return unique([...theirs, ...named, ...rest]).slice(offset, offset + limit);
}

// Home: the newest talks, then one topic after another.
// The cursor: how many pages and how many talks of the next one were shown.
async function feed({ limit = 18, cursor } = {}) {
  let [page, skip] = String(cursor || "0:0").split(":").map(Number);
  const [data] = pages([page === 0 ? "/talks" : topicPath(HOME_TOPICS[page - 1])]);
  const all = ((data && (page === 0 ? data.initialNewest : data.talks)) || []).map(toItem);
  const items = all.slice(skip, skip + limit);
  skip += limit;
  if (skip >= all.length) {
    page += 1;
    skip = 0;
  }
  return { items, cursor: page <= HOME_TOPICS.length ? page + ":" + skip : undefined };
}

function linksOf(page, kind) {
  const links = page && page.recommendations && page.recommendations.links;
  return (links && links[kind] && links[kind].related_links) || [];
}

async function related(url, { limit = 12 } = {}) {
  const [page] = pages([new URL(url).pathname]);
  const picked = linksOf(page, "talks").map((l) => ({
    title: l.title,
    url: l.url,
    thumbnail: l.image_url,
    uploader: "TED",
    kind: "video",
    description: l.description,
    uploadDate: (l.published_time || "").slice(0, 10) || undefined,
  }));
  if (picked.length >= limit) return picked.slice(0, limit);
  // The site's own picks are few: more from the talk's first topic.
  const topic = page && page.videoData && ((page.videoData.topics || {}).nodes || [])[0];
  const [more] = topic ? pages([topicPath(topic.slug)]) : [];
  const here = page && page.videoData && BASE + "/talks/" + page.videoData.slug;
  return unique([...picked, ...((more && more.talks) || []).map(toItem)]).filter((it) => it.url !== here).slice(0, limit);
}

async function searchCollections(query, { limit = 12, offset = 0 } = {}) {
  const topics = topicsFor(query, 3);
  if (topics.length === 0) return [];
  const lists = pages(topics.map(topicPath)).flatMap((p) => ((p && p.playlists) || []).map(toPlaylist));
  return unique(lists).slice(offset, offset + limit);
}

async function collection(url, { limit = 24, offset = 0 } = {}) {
  const [data] = pages([new URL(url).pathname]);
  const p = data && data.playlist;
  if (!p) throw new Error("Could not load the playlist");
  const talks = ((p.videos && p.videos.nodes) || []).map(toItem);
  return {
    title: p.title,
    description: p.description,
    thumbnail: picture(p.primaryImageSet, 960),
    itemCount: talks.length,
    items: talks.slice(offset, offset + limit),
  };
}

async function resolve(url) {
  const [page] = pages([new URL(url).pathname]);
  const v = page && page.videoData;
  const player = v && v.videoPlayerData;
  if (!player) throw new Error("This page has no talk that can be played");
  const { hls, h264 } = player.resources || {};
  const streamUrl = (hls && hls.stream) || (h264 && h264[0] && h264[0].file);
  if (!streamUrl) throw new Error("TED does not offer this talk on its own site");
  let subtitles = [];
  if (hls && hls.metadata) {
    try {
      const meta = annn.http.getJson(hls.metadata);
      subtitles = (meta.subtitles || []).map((s) => ({ lang: s.code, label: s.name, url: s.webvtt }));
    } catch (e) {
      annn.log("no subtitles:", String(e));
    }
  }
  return {
    ...toItem(v),
    streamUrl,
    subtitles,
    referer: BASE + "/",
    description: v.description,
    language: v.language,
  };
}
