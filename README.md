<div align="center">

# AnnnTube Extensions Registry

**Official community extensions catalog for [AnnnTube](https://github.com/HaianCao/AnnnTube)**  
*Declarative · Safe by Design · Auto-validated via CI*

![Extensions](https://img.shields.io/badge/Extensions-12-ff2e63?style=flat-square)
![Schema](https://img.shields.io/badge/Schema-v1-7c3aed?style=flat-square)
![License](https://img.shields.io/badge/License-GPL--3.0-22c55e?style=flat-square)

</div>

---

## Included Extensions

| Extension | Kind | Search | Account Link | Description |
|---|---|:---:|:---:|---|
| **YouTube** (`youtube`) | `source` | Yes | Optional | Search, stream up to 1080p, watch Shorts, and download videos. |
| **Bilibili** (`bilibili`) | `source` | Yes | Optional | Search, stream, and download videos and anime from Bilibili. |
| **SoundCloud** (`soundcloud`) | `source` | Yes | — | Search, stream audio tracks with cover art, and download. |
| **Niconico** (`niconico`) | `source` · JS | Yes | Optional | Search, stream, and download videos from Niconico. |
| **TikTok** (`tiktok`) | `source` | URL | Optional | Stream vertical Shorts and download clips via TikTok links. |
| **Facebook Watch** (`facebook`) | `source` | URL | Optional | Stream and download videos and Reels from Facebook. |
| **Twitch** (`twitch`) | `source` | URL | Optional | Stream and download VODs and clips via Twitch links. |
| **Vimeo** (`vimeo`) | `source` | URL | — | Stream high-bitrate videos and download via Vimeo links. |
| **Dailymotion** (`dailymotion`) | `source` | URL | — | Stream and download videos via Dailymotion links. |
| **Internet Archive** (`internet-archive`) | `source` · JS | Yes | — | Search and stream public-domain films and documentaries from archive.org. |
| **Dracula Studio** (`dracula`) | `theme` | — | — | High-contrast purple & cyan dark palette inspired by Dracula. |
| **Japanese (日本語)** (`lang-ja`) | `language` | — | — | Community Japanese interface translation pack. |

---

## Package Structure

Every extension lives in its own directory under `extensions/<id>/`:

```text
extensions/
  youtube/
    manifest.json   # Required metadata, kind, domains, search_prefix, login_url, contributes
    icon.svg        # Vector icon (<= 8KB, sanitized — no scripts/foreignObject)
    README.md       # Displayed in AnnnTube Marketplace Details tab
    CHANGELOG.md    # Displayed in AnnnTube Marketplace Changelog tab
  internet-archive/
    manifest.json   # kind: "source" + permissions: ["network"]
    main.js         # JS plugin code (search / resolve)
    icon.svg
    README.md
    CHANGELOG.md
  dracula/
    manifest.json   # kind: "theme"
    theme.json      # Safe CSS variable overrides (--bg, --panel, --accent, ...)
    icon.svg
    README.md
    CHANGELOG.md
  lang-ja/
    manifest.json   # kind: "language"
    locale.json     # { "code": "ja", "name": "日本語", "dict": { ... } }
    icon.svg
    README.md
    CHANGELOG.md
```

---

## Source Options

Everything a site needs that differs from the app's defaults goes in its `manifest.json`; the app itself stays site-agnostic. All fields are optional and checked by `npm run build` and again by the app at install time.

| Field | Purpose |
|---|---|
| `login_url`, `login_cookie` | The site's sign-in page (https), and the name of the cookie it sets once the user is signed in, e.g. `"sessionid"`. With both, the app opens the page in a window of its own, closes it as soon as that cookie is there, and gives yt-dlp the cookies of your `domains` only. With just `login_url`, the user signs in in their browser and picks it for its cookies. |
| `ytdlp.embed_url_rule`, `ytdlp.embed_referer` | For a site that shows a video's page to signed-in users only: `{ pattern, replace }` turning its link into the page of its embedded player, used while the user is not signed in and when the video's own page fails, and the page that player is said to be embedded in. Both on your `domains`. |
| `ytdlp.resolve_attempts` | 1–5. How many fresh links to fetch when the site refuses one (default 2). |
| `ytdlp.retry_args` | Extra yt-dlp options on every other attempt. Only `--no-js-runtimes`, `--force-ipv4`, `--force-ipv6`, `--no-cache-dir`. |
| `ytdlp.format` | A yt-dlp format selector replacing the app's own, e.g. `"bv*[height<=720]+ba/b"`. No spaces, cannot start with `-`. |
| `ytdlp.watch_url_template`, `ytdlp.thumbnail_template` | `https://…{id}…` for results that come back as bare ids. The watch URL must be on one of your `domains`. |
| `ytdlp.skip_extractors`, `ytdlp.skip_url_contains` | Drop search results that are channels or playlists. |
| `card_thumbnail_rules` | Up to 4 `{ pattern, replace, shorts? }` regex rewrites to smaller card thumbnails. |
| `ytdlp.shorts_url_template` | A page listing only Shorts, e.g. `"https://www.youtube.com/hashtag/{hashtag}/shorts"`. `{query}` is the search text, `{hashtag}` the text as one hashtag. Everything found there is a Short; when it finds nothing, `short_search_suffix` is used. |
| `ytdlp.shorts_hashtag_tries` | 1–6 (default 1). With `{hashtag}`, how many pages to try per topic: the whole topic, then each two neighbouring words, then single words (longest first), stopping at the first with Shorts. |
| `short_search_suffix` | Added to a query to find this site's Shorts, e.g. `" #shorts"`. |
| `channel_url_contains`, `playlist_url_contains`, `series_url_contains` | Marks of a channel / playlist / series link, e.g. `["/@", "/channel/"]`, `["/playlist?"]`, `["/series/"]`. Such links open in the app as a list (`collection`) instead of playing, and such entries inside a list open as lists too. |
| `ytdlp.collection_search` | Up to 3 pages that list channels, playlists or series for a search: `[{ "kind": "playlist", "url_template": "https://…?q={query}" }]`. Gives the app's "Playlists, channels & series" rows on Home and in search. |
| `short_max_seconds` | How long a Short may be on this source (1–600, default 62). If `media_types` leaves out `"short"`, nothing counts as a Short by length (a 50 s trailer on a film site stays a video). |
| `ytdlp.locale_extractor_args` | yt-dlp `--extractor-args` that tailor listings (search, recommendations, lists) to the user, with `{lang}` (`vi`) and `{region}` (`VN`), e.g. `"youtube:lang={lang}"`. Left out when a value it uses is unknown; if the site refuses it (an unsupported language), the app lists without it. |
| `ytdlp.feed_url` | The site's own recommendations, as a page yt-dlp lists: a yt-dlp feed such as `":ytrec"` or an https page on your `domains`. When it can be had, Home takes it for this source instead of what the app would ask for (see [Recommendations](#recommendations)). |
| `ytdlp.feed_needs_login` | `true` when `feed_url` is the user's own and needs them signed in. Until they are, Home asks this source for what the app picks instead. Needs `feed_url`. |
| `ytdlp.related_url_rule` | `{ pattern, replace }`: turns a video's link into a page yt-dlp lists of videos like it, the site's own pick, e.g. YouTube's Mix: `"https://www.youtube.com/watch?v=$1&list=RD$1"`. Must point to your `domains`. Used under the player, and on Home for videos the user really watched; a video it does not match, or whose page lists nothing else, gets a search for its title. |
| `canonical_url_rules` | Up to 8 `{ pattern, replace }` regex rewrites from the site's other links to a video (short links, Shorts links, links with a start time) to its usual one, so a video watched or hidden is known by any of them. `pattern` should match the whole link (end it with `.*$`). |
| `ytdlp.channel_url_suffix` | Added to a channel's link to reach the page that lists its videos, e.g. `"/videos"` where the channel's own page only lists tabs. |
| `short_url_contains`, `short_title_contains` | Marks that make a result a Short, e.g. `["/shorts/"]`, `["#shorts"]`. Anything up to `short_max_seconds` counts as a Short anyway. |
| `stream_headers` | Up to 12 extra request headers for the streams: `Origin`, `Accept`, `Accept-Language` go everywhere; `Cookie`, `Authorization` and `X-…` only to your `domains`, your `hosts` and the stream's own host. Other headers (`Host`, `Range`, …) are refused. |

What the app already handles for every source, so extensions do not need to: HLS playlists, CDNs that refuse or slow down open-ended ranges, links refused right after resolving or expiring mid-play, separate audio and video kept in sync, DRM-protected videos reported as such, image CDNs that block other sites' Referer.

---

## JS Plugins

A `source` extension can ship its own code in `main.js` instead of relying on a yt-dlp extractor. AnnnTube runs it in a sandboxed QuickJS engine: no file system, no processes, 64 MB memory, and a time limit per call.

Define any of these global functions (sync or `async`):

```js
async function search(query, { limit, offset, kind, lang, region }) {
  // kind: what the app wants — "all", "video" or "short" (the Shorts feed).
  // lang, region: the user's language and country ("vi", "VN"; either may be "").
  //   Every listing hook gets them; use them to ask the site for local results.
  // return [{ title, url, thumbnail?, duration?, uploader?, tags?, kind?: "video" | "short" }]
}
async function recommend(seeds, { limit, offset, follow, kind, lang, region }) {
  // optional: Home's videos from what the app picked. seeds: topics to search (an explore
  // topic last); follow: [{ url, title }] videos of yours the user really watched.
  // Without it the app searches each seed and asks related() for each video to follow.
}
async function related(url, { limit, title, lang, region }) {
  // optional: videos to watch after `url`; same items as search(). Without it the app searches the title.
  // With it, Home also asks it for videos like the ones the user really watched.
}
async function feed({ limit, cursor, kind, lang, region }) {
  // optional: the site's own recommendations; when you return some, Home takes them for your source.
  // cursor: null for the first page, then the one you last returned (any string you like).
  // return { items: [...same items as search()], cursor?: "next" } — no cursor (or just the items) ends it,
  // and Home goes on with what the app picks. Return [] when they cannot be had (not signed in).
}
async function collection(url, { kind, limit, offset, lang, region }) {
  // optional: a list's entries, `limit` from `offset`, in your order.
  // kind: "channel", "playlist" or "series" (what the link or entry was said to be).
  // return { title?, description?, thumbnail?, itemCount?, items: [...same items as search()] }
  //        or just the items. An entry may be a list itself (a series' seasons):
  //        give it kind: "playlist" | "series" | "channel" and maybe itemCount.
  //        Episodes may carry episode: 3; the player's "next" goes down the list.
}
async function searchCollections(query, { limit, offset, lang, region }) {
  // optional: channels, playlists or series matching `query` (or a Home topic):
  // [{ title, url, thumbnail?, uploader?, kind: "playlist" | "series" | "channel", itemCount? }]
}
async function resolve(url) {
  // return { streamUrl, title?, audioUrl?, referer?, userAgent?, headers?, subtitles?: [{ lang, label?, url }],
  //          thumbnail?, duration?, uploader?, description?, uploadDate?, viewCount?, likeCount?, tags? }
  // headers: extra request headers for the streams, same rules as `stream_headers` above.
  // kind?: "video" | "short" — say it when you know; the app trusts it.
}
```

Host API (each part needs a permission in `manifest.json`):

| API | Permission | Notes |
|---|---|---|
| `annn.http.request({ url, method?, headers?, body?, bodyBase64?, responseType?, timeoutMs? })`, `annn.http.get(url, opts?)`, `annn.http.getJson(url, opts?)` | `network` | Only to `domains` and the extra `hosts` you declare. Returns `{ status, url, headers, body }`. `bodyBase64` sends bytes; `responseType: "base64"` returns the body as base64, for binary responses. |
| `annn.http.requestAll([opts or url, ...])` | `network` | Sends up to 6 requests at a time and returns their responses in the same order; one that fails is `{ status: 0, error }` instead of throwing. Counts toward the 60 requests a call may send. |
| `annn.account.signedIn`, and `account: true` in the options of a request | `account` | Sends the request as the user, once they signed in to your source in the app. See [The user's account](#the-users-account). |
| `annn.storage.get(key)`, `.set(key, value)`, `.remove(key)` | `storage` | Small per-plugin key/value store (256 KB). |
| (with `annn.http`) | `local_network` | Lets requests reach this computer and the local network (a home media server, say). Without it the app refuses private, loopback and link-local addresses, also when one of your domains resolves to such an address. Users see this permission before installing. |
| `annn.log(...)`, `console.log(...)` | — | Written to the app's log, and to the extension's Log tab in AnnnTube. |
| `URL`, `URLSearchParams`, `atob(s)`, `btoa(s)` | — | As in browsers. |
| `annn.base64.encode(text)`, `annn.base64.decode(b64)` | — | Base64 of UTF-8 text (unlike `btoa`, any character). `decode` also takes the URL-safe alphabet. |
| `annn.crypto.sha256(text)`, `annn.crypto.hmacSha256(key, text)` | — | Hex digests, for sites that sign their API requests. |
| `annn.settings.get(key)`, `annn.settings.all()` | — | What the user set in the form your manifest's `settings` declare (see below). |

`requestAll`, the binary options, `URL`, base64, `annn.crypto`, `annn.settings` and `annn.account` need AnnnTube 0.2.1 or newer: set `"min_app_version": "0.2.1"` in a manifest that uses them.

### Settings

A JS source can ask the user for things it needs: an API key, a server address, a quality to prefer. Declare the fields in `manifest.json`; AnnnTube shows them as a form in the extension's Settings tab and your script reads them with `annn.settings`:

```json
"settings": [
  { "key": "server", "type": "text", "label": { "en": "Server", "vi": "Máy chủ" }, "placeholder": "https://media.example", "default": "" },
  { "key": "api_key", "type": "secret", "label": "API key", "description": "From your account page." },
  { "key": "page_size", "type": "number", "label": "Results per page", "min": 5, "max": 50, "default": 20 },
  { "key": "hd", "type": "toggle", "label": "Prefer HD", "default": true },
  { "key": "region", "type": "select", "label": "Region", "default": "us",
    "options": [{ "value": "us", "label": "United States" }, { "value": "vn", "label": "Việt Nam" }] }
]
```

```js
async function search(query, { limit }) {
  const key = annn.settings.get("api_key");
  if (!key) throw new Error("Set your API key in the extension's Settings tab");
  // ...
}
```

- Types: `text`, `secret` (a key or token: never shown again once saved, no default), `number` (with optional whole-number `min` / `max`), `toggle`, `select` (1–50 `options`).
- `label`, `description` and option labels are one string or one per language code; the app shows the user's language, else `en`, else the first.
- Keys are 1–32 characters of `a-z`, `0-9` and `_`; at most 20 fields. `npm run build` checks all of this.
- A field the user never set reads as its `default`, else `""` (text, secret), `false` (toggle) or `undefined`.
- Values are kept on the user's computer next to the script, readable by anyone with access to it, and removed when the extension is uninstalled. The script only reads them.
- Needs `"min_app_version": "0.2.1"`.

### The user's account

A JS source can use the account the user signed in to in the app, for the site's own recommendations or what only members see. In `manifest.json`:

```json
"min_app_version": "0.2.1",
"login_url": "https://www.example.com/login",
"login_cookie": "session",
"permissions": ["network", "account"],
"feed_needs_login": true
```

```js
async function feed({ limit, cursor }) {
  if (!annn.account.signedIn) return [];
  const page = cursor || "1";
  const r = annn.http.getJson(`https://www.example.com/api/recommended?page=${page}&limit=${limit}`, { account: true });
  return { items: r.videos.map(toItem), cursor: r.more ? String(Number(page) + 1) : undefined };
}
```

- The app adds the user's cookies itself. Your script never sees them: a `Cookie` header of its own is left out of such a request, and the response has no `Set-Cookie`.
- They go only to your `domains`, over https, also after a redirect; not to your extra `hosts`.
- `account: true` throws when the user is not signed in: look at `annn.account.signedIn` first. Leave it out of requests that do not need it.
- `feed_needs_login` tells the app that `feed()` is of no use without the account: until the user signs in, Home asks your source for what the app picks instead. Leave it out when `feed()` has something for everyone.
- Signing in inside the app works on Windows only so far. Elsewhere `signedIn` is `false`, also when the user picked a browser for its cookies: only yt-dlp can read those.
- Users see this permission before installing, and an update that adds it waits for them.

Rules:
- `url` in search results must be on one of your `domains` so playback routes back to your plugin.
- A video's channel opens in the app when you give `channel_url` in its details and implement `collection()` (yt-dlp sources get it from yt-dlp); otherwise it opens in the browser.
- Lists are one interface for every site: a YouTube playlist, a channel, a TV show with seasons, a course. The app only shows them and plays an entry; how they are found and what is inside is your extension's. Example for a film site: `searchCollections()` returns a show with `kind: "series"`, `collection()` of the show returns its seasons (`kind: "playlist"`), and `collection()` of a season returns episodes with `episode` numbers.
- You decide what is a Short: give each result (and `resolve()`) a `kind`, and return Shorts when asked with `kind: "short"`. The app only guesses (by duration and your `short_*` markers) when you leave `kind` out.
- With `resolve()`, playback and downloads use the links it returns (downloads go through ffmpeg and the app's proxy, so `headers`, HLS and separate audio work the same as in playback). Without it, both fall back to yt-dlp.
- `npm run build` fills in `main_url` and `main_sha256`; AnnnTube refuses a script whose hash does not match.
- Optional `"platforms": ["desktop"]` limits where the plugin can be installed.

### Writing one, step by step

[`examples/peertube`](examples/peertube) is a complete JS source to start from: every hook (search, Home's `feed`, `related`, channels and playlists through `searchCollections` and `collection`, `resolve` with subtitles), settings, `requestAll` and `URL`, commented. `npm test` checks the examples like the published extensions, but they are not in the registry.

1. **Copy it** to `extensions/<your-id>/`, set `id` (the folder's name), `name`, `description`, `domains` and the `settings` you need, and rewrite `main.js` for your site. Keep what you do not need out: a hook you leave out falls back to the app's default.
2. **Run it against the real site** with AnnnTube's runtime, from a checkout of the [AnnnTube repo](https://github.com/HaianCao/AnnnTube) next to this one. It checks the manifest, then calls every hook your script has as the app would, prints what each gave and fails on what the app would refuse (a link off your domains, a second page that repeats the first):

   ```bash
   cd AnnnTube/src-tauri
   ANNN_PLUGIN_DIR=../../annntube-extensions/extensions/<id> ANNN_PLUGIN_QUERY="your query" \
     cargo test --lib live_plugin -- --ignored --nocapture
   # Other settings than the defaults:
   ANNN_PLUGIN_SETTINGS='{"instance":"tilvids.com"}' ANNN_PLUGIN_DIR=... cargo test --lib live_plugin -- --ignored --nocapture
   ```

   `annn.log(...)` prints there too.
3. **Try it in the app** from your own copy of the registry: serve this folder on `127.0.0.1`, build a registry that points there, and set it as the extension source in AnnnTube (Settings → Extensions Registry URL: the path of `registry.json`). Install your extension, then its **Log** tab shows what it printed and the errors it met, and its **Settings** tab the form your manifest declares.

   ```bash
   npx http-server -p 5500 -a 127.0.0.1 &
   REGISTRY_BASE_URL=http://127.0.0.1:5500 npm run build
   ```

   Put the default registry back before committing (`npm run build`), and the registry in the app back to the default (empty).
4. **Check and open a Pull Request**: `npm run build && npm test` (see [Contributing](#contributing-an-extension)).

---

## Recommendations

Home asks each source turned on for videos, in one of two ways:

1. **The site's own recommendations**, when the extension has some (`ytdlp.feed_url`, or a JS `feed()`) and what they need is there: for a feed that needs the user signed in (`feed_needs_login`), that they are.
2. **What the app picks**, otherwise, or once that feed has run out. The app reads the user's history on the device and hands the source only what it gathered from it: a few topics to search, an explore topic, and links of the source's own videos the user really watched, for the source to list more like (`related`). A JS `recommend()` gets all of these and may answer them as it likes.

The app then scores every video found, by every source, on one scale: how well it fits the user's topics and channels, how it was found and how high it came there (a site's own picks first), what the user opened of what Home showed before, and a little for how new and how widely watched it is. It fills the page best first while keeping it varied (no more than two videos of a channel, no copies, a share for explore topics). What the user hid or already watched never comes back.

## Translating AnnnTube

A `language` extension's `locale.json` maps the app's string keys to text: `{ "code": "ja", "name": "日本語", "dict": { "nav.home": "ホーム", ... } }`. [`locale-reference.json`](locale-reference.json) holds every key with its English text, the one to translate from; a key left out shows in English.

- Keep each `{placeholder}` of the English as it is (`"{n} views"` → `"{n} 回視聴"`); the app fills them in.
- `npm run check-locales` shows each pack's coverage and lists what is not translated yet. `npm test` fails on a key the app does not have and on placeholders that differ from the English.
- When the app gains strings, its maintainers refresh the reference from the AnnnTube repo: `node scripts/export-locale-reference.mjs` (it writes `../annntube-extensions/locale-reference.json`).

## Contributing an Extension

1. Create a directory `extensions/<your-id>/` matching your extension's `id` (`a-z`, `0-9`, `-`, `_`, 2–32 chars).
2. Add `manifest.json`, `icon.svg`, `README.md`, and `CHANGELOG.md` (plus `theme.json` for `theme` or `locale.json` for `language`).
3. Rebuild `registry.json` and run all checks locally:
   ```bash
   npm run build
   npm test
   ```
4. Open a Pull Request — GitHub Actions validates schema compliance, domain uniqueness, SVG/CSS safety, and `yt-dlp` extractor compatibility automatically.

### Signed registry

AnnnTube installs and updates extensions from this registry only when `registry.json.sig` is a valid signature of `registry.json` by the AnnnTube release key. Pull Requests are not signed; after merging one, a maintainer rebuilds and signs (the check on `main` fails until then):

```bash
npm run build
npm run sign              # needs the release key (~/.annntube/update-signing-key.pem)
npm test && npm run check-signature
```

Commit `registry.json` and `registry.json.sig` together. A registry you host yourself (Settings → extension source) needs no signature: the app asks you to confirm it instead.

## License

[GNU General Public License v3.0](LICENSE)
