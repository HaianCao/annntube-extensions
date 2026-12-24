// Podcasts — shows and episodes found through Apple's open podcast directory,
// for AnnnTube (JS runtime). The sound comes from each show's own server.
//
// The directory: https://performance-partners.apple.com/search-api (search and
// lookup, about 20 requests a minute) and https://rss.marketingtools.apple.com
// (charts). A link of an episode is its show's, with the episode's id in "i".

const DIRECTORY = "https://itunes.apple.com";
const CHARTS = "https://rss.marketingtools.apple.com/api/v2";
const MOST = 200; // What the directory gives at most in one answer.
const SHOWS_A_PAGE = 8;

function country(region) {
  const chosen = annn.settings.get("country");
  const code = chosen && chosen !== "auto" ? chosen : region;
  return /^[a-z]{2}$/i.test(code || "") ? code.toLowerCase() : "us";
}

function directory(path, params) {
  return annn.http.getJson(DIRECTORY + path + "?" + new URLSearchParams(params)).results || [];
}

const bigger = (url, side) => url && url.replace(/\/\d+x\d+(bb)?\.(jpg|png)$/, `/${side}x${side}bb.$2`);

function toEpisode(e) {
  return {
    id: String(e.trackId),
    title: e.trackName,
    // Without the campaign parameters, so an episode has one link.
    url: e.trackViewUrl.replace(/&uo=\d+$/, ""),
    thumbnail: bigger(e.artworkUrl600 || e.artworkUrl160, 600),
    duration: (e.trackTimeMillis || 0) / 1000,
    uploader: e.collectionName,
    channelUrl: showUrl(e),
    tags: (e.genres || []).map((g) => g.name || g).filter((g) => g !== "Podcasts"),
    kind: "video",
    description: e.description || e.shortDescription,
    uploadDate: (e.releaseDate || "").slice(0, 10) || undefined,
  };
}

function showUrl(e) {
  const m = /podcasts\.apple\.com\/([a-z]{2})\//.exec(e.trackViewUrl || e.collectionViewUrl || "");
  return `https://podcasts.apple.com/${m ? m[1] : "us"}/podcast/id${e.collectionId}`;
}

function toShow(s) {
  return {
    title: s.collectionName,
    url: showUrl(s),
    thumbnail: bigger(s.artworkUrl600 || s.artworkUrl100, 600),
    uploader: s.artistName,
    kind: "channel",
    itemCount: s.trackCount,
  };
}

const isEpisode = (e) => e.wrapperType === "podcastEpisode" && e.episodeUrl && e.trackViewUrl;

/** What a link is: a show, and the episode when it names one. */
function parseLink(url) {
  const u = new URL(url);
  const show = /\/id(\d+)/.exec(u.pathname);
  if (!show) throw new Error("Not a link of a podcast");
  const c = /^\/([a-z]{2})\//.exec(u.pathname);
  return { show: show[1], episode: u.searchParams.get("i"), country: c ? c[1] : "us" };
}

/** The newest episodes of a show, and the show itself. */
function episodesOf(show, where, limit) {
  const found = directory("/lookup", { id: show, country: where, media: "podcast", entity: "podcastEpisode", limit });
  return { info: found.find((x) => x.wrapperType === "track"), episodes: found.filter(isEpisode) };
}

async function search(query, { limit = 18, offset = 0, region } = {}) {
  // The directory does not page, and gives far fewer than the limit: ask for
  // the most and take this page out of it.
  if (offset >= MOST) return [];
  const found = directory("/search", {
    term: query,
    media: "podcast",
    entity: "podcastEpisode",
    country: country(region),
    limit: MOST,
  });
  return found.filter(isEpisode).slice(offset, offset + limit).map(toEpisode);
}

async function searchCollections(query, { limit = 12, offset = 0, region } = {}) {
  if (offset >= MOST) return [];
  const found = directory("/search", {
    term: query,
    media: "podcast",
    entity: "podcast",
    country: country(region),
    limit: MOST,
  });
  return found.slice(offset, offset + limit).map(toShow);
}

// Home: the newest episodes of the country's most heard shows, a few shows at
// a time. The cursor is how many shows were gone through.
async function feed({ limit = 18, cursor, region } = {}) {
  const where = country(region);
  const start = Number(cursor) || 0;
  const chart = annn.http.getJson(`${CHARTS}/${where}/podcasts/top/50/podcasts.json`).feed.results;
  const shows = chart.slice(start, start + SHOWS_A_PAGE).map((s) => s.id);
  if (shows.length === 0) return { items: [] };
  const each = Math.max(1, Math.ceil(limit / shows.length));
  const found = directory("/lookup", { id: shows.join(","), country: where, media: "podcast", entity: "podcastEpisode", limit: each }).filter(isEpisode);
  // One of each show, then the second of each, so none fills the page.
  const items = [];
  for (let i = 0; i < each; i++) {
    for (const id of shows) {
      const e = found.filter((x) => String(x.collectionId) === id)[i];
      if (e) items.push(toEpisode(e));
    }
  }
  const next = start + SHOWS_A_PAGE;
  return { items: items.slice(0, limit), cursor: next < chart.length ? String(next) : undefined };
}

async function related(url, { limit = 12 } = {}) {
  const link = parseLink(url);
  const { episodes } = episodesOf(link.show, link.country, limit + 1);
  return episodes.filter((e) => String(e.trackId) !== link.episode).slice(0, limit).map(toEpisode);
}

async function collection(url, { limit = 24, offset = 0 } = {}) {
  const link = parseLink(url);
  const { info, episodes } = episodesOf(link.show, link.country, MOST);
  if (!info && episodes.length === 0) throw new Error("This podcast is not in the directory");
  return {
    title: info && info.collectionName,
    description: info && info.artistName,
    thumbnail: info && bigger(info.artworkUrl600, 600),
    itemCount: episodes.length,
    items: episodes.slice(offset, offset + limit).map(toEpisode),
  };
}

async function resolve(url) {
  const link = parseLink(url);
  const { episodes } = episodesOf(link.show, link.country, MOST);
  const e = link.episode ? episodes.find((x) => String(x.trackId) === link.episode) : episodes[0];
  if (e) return { ...toEpisode(e), streamUrl: e.episodeUrl };
  // An older episode: its page names the file.
  const page = annn.http.get(url);
  const files = [...page.body.matchAll(/"streamUrl":("(?:[^"\\]|\\.)*")/g)].map((m) => JSON.parse(m[1]));
  const file = files.find((f) => /^https?:/.test(f) && !/\/\/[^/]*\.apple\.com\//.test(f));
  if (!file) throw new Error("This episode has no file that can be played; it may be for subscribers only");
  const title = /<meta property="og:title" content="([^"]*)"/.exec(page.body);
  const image = /<meta property="og:image" content="([^"]*)"/.exec(page.body);
  const text = (s) => s.replace(/&quot;/g, '"').replace(/&#x27;|&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
  return { streamUrl: file, title: title ? text(title[1]) : undefined, thumbnail: image ? text(image[1]) : undefined, kind: "video" };
}
