// Niconico source for AnnnTube: search and popular videos through the site's own search API.
//
// yt-dlp reads Niconico's search page, which stopped working when the page
// changed; the API below is documented and meant for other programs:
// https://site.nicovideo.jp/search-api-docs/snapshot (its data is a day old
// at most). There is no resolve() here, so AnnnTube plays and downloads with
// yt-dlp, which still reads the videos themselves.

const API = "https://snapshot.search.nicovideo.jp/api/v2/snapshot/video/contents/search";
const SITE_API = "https://nvapi.nicovideo.jp";
const FIELDS = "contentId,title,description,tags,lengthSeconds,startTime,thumbnailUrl,viewCounter,likeCounter,commentCounter,userId";
// The API's own limits.
const MAX_LIMIT = 100;
const MAX_OFFSET = 100000;
/** How many of the user's topics are searched for one page of Home. */
const MAX_TOPICS = 3;
const POPULAR_DAYS = 10;
/** Music, games, anime, animals, cooking and technology, as the site names them. */
const GENRES = ["音楽・サウンド", "ゲーム", "アニメ", "動物", "料理", "技術・工作"];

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

/** The page of a user, by their number. Companies have channels, which the site gives no list of. */
const userUrl = (id) => (id ? "https://www.nicovideo.jp/user/" + id : null);

function toItem(v) {
  return {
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
    channelUrl: userUrl(v.userId),
  };
}

/** A link to the search API with `params`. */
function snapshotUrl(params) {
  const all = { fields: FIELDS, _context: "annntube", ...params };
  return `${API}?${Object.keys(all).map((k) => `${encodeURIComponent(k)}=${encodeURIComponent(all[k])}`).join("&")}`;
}

/** The videos in one answer of the search API; none when it failed. */
function found(res) {
  return res.status === 200 ? (JSON.parse(res.body).data || []).map(toItem) : [];
}

/** Gives for a query the link to `limit` results from `offset`, or null. */
function searchUrlFor(limit, offset) {
  return (query) => {
    // A leading "-" excludes a word and quotes must be in pairs; what a user
    // types is only words.
    const words = String(query).replace(/["\\]/g, " ").replace(/(^|\s)-+/g, "$1").trim();
    if (!words || offset > MAX_OFFSET) return null;
    return snapshotUrl({
      q: words,
      targets: "title,tags",
      _sort: "-viewCounter",
      _offset: offset,
      _limit: Math.max(1, Math.min(limit, MAX_LIMIT)),
    });
  };
}

/** Words to search for that go on from what was typed so far. */
function suggest(query, { limit = 8 } = {}) {
  const res = annn.http.getJson(`https://sug.search.nicovideo.jp/suggestion/expand/${encodeURIComponent(query)}`);
  return ((res && res.candidates) || []).slice(0, limit);
}

async function search(query, { limit = 18, offset = 0 } = {}) {
  const url = searchUrlFor(limit, offset)(query);
  if (!url) return [];
  const res = annn.http.getJson(url);
  return ((res && res.data) || []).map(toItem);
}

/** The options of a request to the site's own API, as its pages send them. */
function siteRequest(path, account) {
  const opts = { url: `${SITE_API}${path}`, headers: { "X-Frontend-Id": "6", "X-Frontend-Version": "0" } };
  return account ? { ...opts, account: true } : opts;
}

/** Videos as the site's own API lists them, without those it would not play. */
function siteItems(list) {
  return list
    .filter((v) => v && v.id && v.title && !v.isPaymentRequired && !v.requireSensitiveMasking)
    .map((v) => ({
      title: v.title,
      url: "https://www.nicovideo.jp/watch/" + v.id,
      thumbnail: (v.thumbnail && (v.thumbnail.largeUrl || v.thumbnail.url)) || null,
      duration: v.duration || 0,
      uploader: (v.owner && v.owner.name) || null,
      kind: "video",
      description: v.shortDescription || null,
      uploadDate: v.registeredAt || null,
      viewCount: v.count && v.count.view,
      likeCount: v.count && v.count.like,
      commentCount: v.count && v.count.comment,
      channelUrl: v.owner && v.owner.type === "user" ? userUrl(v.owner.id) : null,
    }));
}

/** The videos in one answer of the site's recommendations; none when it failed. */
function recommended(res) {
  if (res.status !== 200) return [];
  const data = JSON.parse(res.body).data;
  return siteItems(((data && data.items) || []).map((it) => it.content));
}

/** A user's page: nicovideo.jp/user/<number>. */
async function collection(url, { limit = 24, offset = 0 } = {}) {
  const id = /\/user\/(\d+)\/?(?:video)?\/?(?:[?#]|$)/.exec(url);
  if (!id) throw new Error("Not a link of a user on Niconico");
  const size = Math.max(1, Math.min(limit, MAX_LIMIT));
  // Its pages have numbers, and the app may ask from any place.
  const first = Math.floor(offset / size) + 1;
  const pages = offset % size ? [first, first + 1] : [first];
  const answers = annn.http.requestAll([
    siteRequest(`/v1/users/${id[1]}`),
    ...pages.map((page) => siteRequest(`/v3/users/${id[1]}/videos?sortKey=registeredAt&sortOrder=desc&pageSize=${size}&page=${page}`)),
  ]);
  const [about, ...lists] = answers.map((res) => (res.status === 200 ? JSON.parse(res.body).data : null));
  if (!about || !lists[0]) throw new Error("This user's videos are not public");
  const videos = lists.flatMap((l) => (l && l.items) || []).map((it) => it.essential);
  return {
    title: about.user.nickname,
    description: about.user.strippedDescription || null,
    thumbnail: (about.user.icons && about.user.icons.large) || null,
    itemCount: lists[0].totalCount,
    items: siteItems(videos.slice(offset % size, (offset % size) + size)),
  };
}

function likeVideo(url, limit) {
  const id = /\/watch\/([a-z]{2}\d+|\d+)|nico\.ms\/([a-z]{2}\d+)/.exec(url);
  if (!id) return null;
  const count = Math.max(1, Math.min(limit, 25));
  return siteRequest(`/v1/recommend?recipeId=video_watch_recommendation&videoId=${id[1] || id[2]}&limit=${count}&site=nicovideo&_frontendId=6`);
}

async function related(url, { limit = 18, title } = {}) {
  const request = likeVideo(url, limit);
  const found = request ? recommended(annn.http.request(request)) : [];
  return found.length || !title ? found.slice(0, limit) : search(title, { limit });
}

/** The request for the most watched videos of the last days in one genre. */
function popularIn(genre, limit, offset) {
  // The API's times are Japan's, and its data is up to a day old.
  const since = new Date(Date.now() - POPULAR_DAYS * 86400000).toISOString().slice(0, 10);
  return snapshotUrl({
    q: "",
    targets: "title",
    "filters[startTime][gte]": `${since}T00:00:00+09:00`,
    "filters[genre][0]": genre,
    _sort: "-viewCounter",
    _offset: offset,
    _limit: limit,
  });
}

/** One of each list in turn, without repeats. */
function inTurn(lists, limit) {
  const seen = new Set();
  const out = [];
  for (let i = 0; out.length < limit && lists.some((l) => i < l.length); i++) {
    for (const it of lists.map((l) => l[i])) {
      if (it && !seen.has(it.url) && out.length < limit) {
        seen.add(it.url);
        out.push(it);
      }
    }
  }
  return out;
}

/**
 * Home's videos: more like those the user watched here, what the site picks
 * for them when signed in, and what is found on their topics. Few topics find
 * anything in other languages than Japanese, so popular videos fill up, a few
 * of each genre: by views alone, one running joke takes the whole list.
 */
async function recommend(seeds, { limit = 18, offset = 0, follow = [], kind } = {}) {
  if (kind === "short") return [];
  const like = follow.map((v) => likeVideo(v.url, 25)).filter(Boolean).slice(0, 2);
  const own = annn.account.signedIn
    ? [siteRequest("/v1/recommend?recipeId=video_top_recommend&limit=10&site=nicovideo&_frontendId=6", true)]
    : [];
  const topics = seeds.map(searchUrlFor(6, offset)).filter(Boolean).slice(0, MAX_TOPICS);
  const each = Math.ceil(limit / GENRES.length) + 1;
  const popular = GENRES.map((genre) => popularIn(genre, each, Math.floor((offset * each) / Math.max(1, limit))));

  const answers = annn.http.requestAll([...like, ...own, ...topics, ...popular]);
  const lists = answers.map((res, i) => {
    try {
      return i < like.length + own.length ? recommended(res) : found(res);
    } catch (e) {
      // One list that cannot be read leaves the others.
      annn.log(`recommend: ${e}`);
      return [];
    }
  });
  const chosen = inTurn(lists.slice(0, like.length + own.length + topics.length), limit);
  const urls = new Set(chosen.map((it) => it.url));
  const fill = inTurn(lists.slice(-GENRES.length), limit).filter((it) => !urls.has(it.url));
  return [...chosen, ...fill].slice(0, limit);
}
