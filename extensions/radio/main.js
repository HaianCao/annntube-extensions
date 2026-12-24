// Radio — live stations from all over the world, for AnnnTube (JS runtime).
//
// The stations come from Radio Browser, an open directory its users keep:
// https://docs.radio-browser.info/. It has no key. The sound comes from each
// station's own server. A link of a station is its page in the directory.

// The same directory on several servers: the next is asked when one is down.
const SERVERS = ["de1", "fi1", "de2", "at1", "all"].map((s) => `https://${s}.api.radio-browser.info`);
const PAGE = "https://www.radio-browser.info/history/";
const MOST = 100; // How many stations of a name, and as many of a kind, a search looks at.
// Private feeds of a paid service that people put in the directory.
const LEFT_OUT = /(^|\.)(zmdcdn\.me|zadn\.vn)$/;

/** The answers to several questions, asked at once. Only the first has to be
 * answered; another that is not comes back as an empty list. */
function ask(...paths) {
  for (const server of SERVERS) {
    const got = annn.http.requestAll(paths.map((p) => ({ url: server + p, timeoutMs: 6000 })));
    if (got[0].status === 200) return got.map((r) => (r.status === 200 ? JSON.parse(r.body) : []));
  }
  throw new Error("The directory of stations does not answer");
}

/** Stations that answered the directory's last check, most listened first. */
const stations = (params) =>
  "/json/stations/search?" + new URLSearchParams({ hidebroken: "true", order: "clickcount", reverse: "true", ...params });

function country(region) {
  const chosen = annn.settings.get("country");
  const code = chosen && chosen !== "auto" ? chosen : region;
  return /^[a-z]{2}$/i.test(code || "") ? code.toUpperCase() : "US";
}

const words = (list) => String(list || "").split(",").map((w) => w.trim()).filter(Boolean);

/** Without what cannot be played or is there twice: the same name in the same
 * country is one station with several addresses; the first is most used. */
function clean(list) {
  const seen = new Set();
  return list.filter((s) => {
    const name = (s.name || "").trim().toLowerCase();
    let host;
    try {
      host = new URL(s.url_resolved || s.url).hostname;
    } catch (_) {
      return false;
    }
    const key = name + "|" + s.countrycode;
    if (!name || LEFT_OUT.test(host) || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** Some names are a list of all the music there is. */
const short = (name) => (name.length > 70 ? name.slice(0, 68).trim() + "…" : name);

function toItem(s) {
  const place = [s.state, s.country].map((p) => (p || "").trim()).filter(Boolean).join(", ");
  const quality = [s.codec !== "UNKNOWN" && s.codec, s.bitrate > 0 && `${s.bitrate} kbps`].filter(Boolean).join(" ");
  return {
    id: s.stationuuid,
    title: short(s.name.trim()),
    url: PAGE + s.stationuuid,
    thumbnail: /^https?:/.test(s.favicon || "") ? s.favicon : undefined,
    duration: 0,
    uploader: place || undefined,
    tags: words(s.tags).slice(0, 8),
    kind: "video",
    liveStatus: "is_live",
    description: [quality, s.homepage].filter(Boolean).join("\n") || undefined,
    language: words(s.languagecodes)[0],
  };
}

async function search(query, { limit = 18, offset = 0 } = {}) {
  const text = String(query).trim();
  if (!text) return [];
  // By name first, then stations of that kind ("jazz", "news").
  const found = clean(ask(stations({ name: text, limit: MOST }), stations({ tag: text.toLowerCase(), limit: MOST })).flat());
  return found.slice(offset, offset + limit).map(toItem);
}

// Home: the country's stations, then those the whole world listens to. The
// cursor says which of the two, and how many were gone through.
async function feed({ limit = 18, cursor, region } = {}) {
  const [part, start] = /^(home|world):(\d+)$/.exec(cursor || "home:0").slice(1);
  const from = Number(start);
  const where = country(region);
  const [found] = ask(stations({ limit, offset: from, ...(part === "home" ? { countrycode: where } : {}) }));
  const next = `${part}:${from + limit}`;
  const items = clean(found).filter((s) => part === "home" || s.countrycode !== where).map(toItem);
  if (found.length === limit && from + limit < 500) return { items, cursor: next };
  return { items, cursor: part === "home" ? "world:0" : undefined };
}

function idOf(url) {
  const id = /\/history\/([0-9a-f-]{36})/i.exec(url);
  if (!id) throw new Error("Not a link of a station");
  return id[1];
}

function only(found) {
  if (!found[0]) throw new Error("This station is no longer in the directory");
  return found[0];
}

/** Stations of the same kind in the same country, then its other stations. */
async function related(url, { limit = 12 } = {}) {
  const s = only(ask("/json/stations/byuuid/" + idOf(url))[0]);
  const kind = words(s.tags)[0];
  const near = { countrycode: s.countrycode, limit: limit + 1 };
  return clean(ask(...(kind ? [stations({ ...near, tag: kind })] : []), stations(near)).flat())
    .filter((x) => x.stationuuid !== s.stationuuid)
    .slice(0, limit)
    .map(toItem);
}

async function resolve(url) {
  const id = idOf(url);
  // The second tells the directory that the station is listened to, as it asks
  // players to; without an answer only its count of listeners misses one.
  const s = only(ask("/json/stations/byuuid/" + id, "/json/url/" + id)[0]);
  return { ...toItem(s), streamUrl: s.url_resolved || s.url };
}
