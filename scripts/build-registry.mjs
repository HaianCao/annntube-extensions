import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

const root = path.resolve(import.meta.dirname, "..");
const extDir = path.join(root, "extensions");
// Example extensions to learn from: held to the same rules, not published.
const examplesDir = path.join(root, "examples");
const outPath = path.join(root, "registry.json");
const checkOnly = process.argv.includes("--check");

const VALID_KINDS = new Set(["source", "theme", "language", "captions"]);
const VALID_MEDIA_TYPES = new Set(["video", "short", "audio"]);
const VALID_COLOR_SCHEMES = new Set(["dark", "light"]);
const VALID_PERMISSIONS = new Set(["network", "storage", "local_network", "account"]);
const VALID_PLATFORMS = new Set(["desktop", "mobile"]);
// Where JS plugin scripts are served from once pushed. Override for local testing,
// e.g. REGISTRY_BASE_URL=http://127.0.0.1:5500 npm run build
const RAW_BASE_URL = (
  process.env.REGISTRY_BASE_URL ??
  "https://raw.githubusercontent.com/HaianCao/annntube-extensions/main"
).replace(/\/+$/, "");
const MAX_SCRIPT_BYTES = 2 * 1024 * 1024;
// yt-dlp options a source may ask for on retries (same list as the app's
// ALLOWED_RETRY_ARGS): only ones that change how a site is read.
const ALLOWED_RETRY_ARGS = new Set(["--no-js-runtimes", "--force-ipv4", "--force-ipv6", "--no-cache-dir"]);

/** Whether `raw` is an https link with no account in it, on one of `domains`
 * when they are given. */
function isPlainLink(raw, maxChars, domains) {
  if (typeof raw !== "string" || raw.length > maxChars || /\s/.test(raw) || !URL.canParse(raw)) return false;
  const url = new URL(raw);
  return url.protocol === "https:" && !url.username && !url.password && (!domains || onDomains(url.hostname, domains));
}

/** Whether `raw` is such a link once filled in: it uses one of the `needed`
 * placeholders, maybe some of the `allowed` ones, and no other. */
function isLinkTemplate(raw, needed, domains, allowed = []) {
  if (typeof raw !== "string" || raw.length > 200 || !needed.some((p) => raw.includes(p))) return false;
  const filled = [...needed, ...allowed].reduce((t, p) => t.replaceAll(p, "x"), raw);
  return !/[{}]/.test(filled) && isPlainLink(filled, 200, domains);
}

/** Site-specific yt-dlp settings; mirrors validate_ytdlp_options in the app. */
function validateYtdlpOptions(raw, dirName, kind, domains, isJs) {
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== "object" || Array.isArray(raw)) throw new Error(`${dirName}: 'ytdlp' must be an object`);
  if (kind !== "source" || isJs) throw new Error(`${dirName}: 'ytdlp' is only for yt-dlp source extensions`);
  const out = {};
  if (raw.resolve_attempts !== undefined) {
    const n = raw.resolve_attempts;
    if (!Number.isInteger(n) || n < 1 || n > 5) throw new Error(`${dirName}: resolve_attempts must be 1..5`);
    out.resolve_attempts = n;
  }
  if (raw.format !== undefined && raw.format !== null) {
    // Mirrors validate_format in the app: a yt-dlp selector, nothing more.
    const f = raw.format;
    if (typeof f !== "string" || !f || f.length > 500 || f.startsWith("-") || !/^[A-Za-z0-9\[\]<>=!?*^$~,./+_:\-()]+$/.test(f)) {
      throw new Error(`${dirName}: invalid ytdlp.format`);
    }
    out.format = f;
  }
  const retry = validateStringList(raw.retry_args, dirName, "retry_args", (a) => ALLOWED_RETRY_ARGS.has(a), ALLOWED_RETRY_ARGS.size);
  if (retry.length) out.retry_args = retry;
  if (raw.watch_url_template !== undefined && raw.watch_url_template !== null) {
    if (!isLinkTemplate(raw.watch_url_template, ["{id}"], domains)) {
      throw new Error(`${dirName}: watch_url_template must be an https link on its domains with {id}`);
    }
    out.watch_url_template = raw.watch_url_template;
  }
  if (raw.thumbnail_template !== undefined && raw.thumbnail_template !== null) {
    if (!isLinkTemplate(raw.thumbnail_template, ["{id}"])) {
      throw new Error(`${dirName}: thumbnail_template must be an https link with {id}`);
    }
    out.thumbnail_template = raw.thumbnail_template;
  }
  if (raw.shorts_url_template !== undefined && raw.shorts_url_template !== null) {
    // Mirrors validate_query_template in the app: a page listing only Shorts.
    if (!isLinkTemplate(raw.shorts_url_template, ["{query}", "{hashtag}"], domains)) {
      throw new Error(`${dirName}: shorts_url_template must be an https link on its domains with {query} or {hashtag}`);
    }
    out.shorts_url_template = raw.shorts_url_template;
  }
  if (raw.shorts_hashtag_tries !== undefined && raw.shorts_hashtag_tries !== null) {
    // Mirrors the app: 1..6 pages per topic, only with a {hashtag} template.
    const n = raw.shorts_hashtag_tries;
    if (!Number.isInteger(n) || n < 1 || n > 6 || !(out.shorts_url_template || "").includes("{hashtag}")) {
      throw new Error(`${dirName}: shorts_hashtag_tries must be 1..6 with a {hashtag} shorts_url_template`);
    }
    out.shorts_hashtag_tries = n;
  }
  if (raw.channel_url_suffix !== undefined && raw.channel_url_suffix !== null) {
    // Mirrors the app: a path like "/videos" added to a channel's link.
    const sfx = raw.channel_url_suffix;
    if (typeof sfx !== "string" || !/^\/[A-Za-z0-9_\/-]{0,31}$/.test(sfx)) {
      throw new Error(`${dirName}: channel_url_suffix must look like "/videos"`);
    }
    out.channel_url_suffix = sfx;
  }
  if (raw.suggest !== undefined && raw.suggest !== null) {
    // Mirrors the app: a page answering what was typed with a JSON list of words.
    const { url_template: t, items = "", text = "" } = raw.suggest;
    const bad = () => new Error(`${dirName}: ytdlp.suggest needs an https url_template on its domains with {query}, and JSON pointers in items and text`);
    if (!isLinkTemplate(t, ["{query}"], domains, ["{lang}", "{region}"])) throw bad();
    for (const p of [items, text]) {
      if (typeof p !== "string" || !/^(\/\S*)?$/.test(p) || p.length > 100) throw bad();
    }
    out.suggest = { url_template: t, items, text };
  }
  if (raw.collection_search !== undefined && raw.collection_search !== null) {
    // Mirrors the app: up to 3 pages listing channels, playlists or series for a {query}.
    const list = raw.collection_search;
    if (!Array.isArray(list) || list.length > 3) throw new Error(`${dirName}: collection_search must be a list of up to 3 pages`);
    out.collection_search = list.map((c) => {
      const fits = c && ["channel", "playlist", "series"].includes(c.kind) && isLinkTemplate(c.url_template, ["{query}"], domains);
      if (!fits) throw new Error(`${dirName}: collection_search needs kind channel/playlist/series and an https url_template on its domains with {query}`);
      return { kind: c.kind, url_template: c.url_template };
    });
  }
  if (raw.list_extractor_args !== undefined && raw.list_extractor_args !== null) {
    // Mirrors the app (validate_list_extractor_args): one extractor:key or extractor:key=value.
    const t = raw.list_extractor_args;
    if (typeof t !== "string" || t.length > 120 || !/^[A-Za-z0-9_]+:[A-Za-z0-9_=,;.-]+$/.test(t)) {
      throw new Error(`${dirName}: list_extractor_args must look like "extractor:key" or "extractor:key=value"`);
    }
    out.list_extractor_args = t;
  }
  if (raw.locale_extractor_args !== undefined && raw.locale_extractor_args !== null) {
    // Mirrors the app (validate_locale_extractor_args): one extractor:key=value
    // setting that uses {lang} or {region}, nothing yt-dlp could read as an option.
    const t = raw.locale_extractor_args;
    const plain = typeof t === "string" ? t.replaceAll("{lang}", "").replaceAll("{region}", "") : "";
    const ok =
      typeof t === "string" &&
      t.length <= 120 &&
      plain.length !== t.length &&
      /^[A-Za-z0-9_]+:[A-Za-z0-9_:=,;.-]*=[A-Za-z0-9_:=,;.-]*$/.test(plain);
    if (!ok) throw new Error(`${dirName}: locale_extractor_args must look like "youtube:lang={lang}"`);
    out.locale_extractor_args = t;
  }
  if (raw.feed_url !== undefined && raw.feed_url !== null) {
    // Mirrors the app: a yt-dlp feed name (":ytrec") or a page on the source's domains.
    const f = raw.feed_url;
    if (!(typeof f === "string" && /^:[A-Za-z0-9]{1,32}$/.test(f)) && !isPlainLink(f, 300, domains)) throw new Error(`${dirName}: ytdlp.feed_url must be a yt-dlp feed like ":ytrec" or an https page on its domains`);
    out.feed_url = f;
  }
  if (raw.feed_needs_login) {
    if (!out.feed_url) throw new Error(`${dirName}: ytdlp.feed_needs_login needs a feed_url`);
    out.feed_needs_login = true;
  }
  if (raw.related_url_rule !== undefined && raw.related_url_rule !== null) {
    const [rule] = validateUrlRules([raw.related_url_rule], dirName, "ytdlp.related_url_rule");
    if (!isPlainLink(rule.replace.replaceAll("$", ""), 200, domains)) throw new Error(`${dirName}: ytdlp.related_url_rule must point to one of its domains`);
    out.related_url_rule = rule;
  }
  if (raw.embed_url_rule !== undefined && raw.embed_url_rule !== null) {
    const [rule] = validateUrlRules([raw.embed_url_rule], dirName, "ytdlp.embed_url_rule");
    if (!isPlainLink(rule.replace.replaceAll("$", ""), 200, domains)) throw new Error(`${dirName}: ytdlp.embed_url_rule must point to one of its domains`);
    out.embed_url_rule = rule;
  }
  if (raw.embed_referer !== undefined && raw.embed_referer !== null) {
    const r = raw.embed_referer;
    if (!out.embed_url_rule || !isPlainLink(r, 200, domains)) throw new Error(`${dirName}: ytdlp.embed_referer must be an https page of its domains and needs an embed_url_rule`);
    out.embed_referer = r;
  }
  const ex = validateStringList(raw.skip_extractors, dirName, "skip_extractors", (e) => /^[A-Za-z0-9]{1,40}$/.test(e), 10);
  if (ex.length) out.skip_extractors = ex;
  const sk = validateStringList(raw.skip_url_contains, dirName, "skip_url_contains", (e) => e.length > 0 && e.length <= 40 && !/\s/.test(e), 10);
  if (sk.length) out.skip_url_contains = sk;
  return out;
}

/** Extra stream request headers; mirrors plugins/headers.rs in the app. */
function validateStreamHeaders(raw, dirName, kind) {
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== "object" || Array.isArray(raw)) throw new Error(`${dirName}: 'stream_headers' must be an object`);
  const entries = Object.entries(raw);
  if (!entries.length) return null;
  if (kind !== "source") throw new Error(`${dirName}: 'stream_headers' is only for source extensions`);
  if (entries.length > 12) throw new Error(`${dirName}: at most 12 stream_headers`);
  const open = new Set(["origin", "accept", "accept-language"]);
  const cred = new Set(["cookie", "authorization"]);
  for (const [name, value] of entries) {
    const n = name.trim().toLowerCase();
    const okName = /^[a-z0-9-]{1,64}$/.test(n) && (open.has(n) || cred.has(n) || (n.startsWith("x-") && n.length > 2));
    if (!okName) throw new Error(`${dirName}: stream_headers does not allow '${name}' (Origin, Accept, Accept-Language, Cookie, Authorization, X-…)`);
    if (typeof value !== "string" || value.length > 4096 || /[\u0000-\u001f\u007f]/.test(value)) {
      throw new Error(`${dirName}: invalid value for stream header '${name}'`);
    }
  }
  return raw;
}

/** How a source marks its Shorts; mirrors validate_short_fields in the app. */
function validateShortFields(m, dirName) {
  const out = {};
  if (m.short_search_suffix !== undefined && m.short_search_suffix !== null) {
    const sfx = m.short_search_suffix;
    if (typeof sfx !== "string" || !sfx.trim() || sfx.length > 24 || /[\u0000-\u001f]/.test(sfx)) {
      throw new Error(`${dirName}: invalid short_search_suffix`);
    }
    out.short_search_suffix = sfx;
  }
  const ok = (v) => v.trim().length > 0 && v.length <= 40 && !/[\u0000-\u001f]/.test(v);
  const urls = validateStringList(m.short_url_contains, dirName, "short_url_contains", ok, 10);
  if (urls.length) out.short_url_contains = urls;
  const titles = validateStringList(m.short_title_contains, dirName, "short_title_contains", ok, 10);
  if (titles.length) out.short_title_contains = titles;
  const channels = validateStringList(m.channel_url_contains, dirName, "channel_url_contains", ok, 10);
  if (channels.length) out.channel_url_contains = channels;
  const playlists = validateStringList(m.playlist_url_contains, dirName, "playlist_url_contains", ok, 10);
  if (playlists.length) out.playlist_url_contains = playlists;
  const series = validateStringList(m.series_url_contains, dirName, "series_url_contains", ok, 10);
  if (series.length) out.series_url_contains = series;
  if (m.short_max_seconds !== undefined && m.short_max_seconds !== null) {
    const n = m.short_max_seconds;
    if (!Number.isInteger(n) || n < 1 || n > 600) throw new Error(`${dirName}: short_max_seconds must be 1..600`);
    out.short_max_seconds = n;
  }
  return out;
}

function onDomains(host, domains) {
  return domains.some((d) => host === d || host.endsWith(`.${d}`));
}

/** Link rules (canonical_url_rules, ytdlp.related_url_rule, ytdlp.embed_url_rule); mirrors validate_url_rules in the app. */
function validateUrlRules(raw, dirName, field = "canonical_url_rules") {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw) || raw.length > 8) throw new Error(`${dirName}: at most 8 ${field}`);
  return raw.map((r) => {
    const ok =
      r && typeof r.pattern === "string" && r.pattern.length > 0 && r.pattern.length <= 300 && !/\s/.test(r.pattern) &&
      typeof r.replace === "string" && r.replace.startsWith("https://") && r.replace.length <= 200 && !/\s/.test(r.replace);
    if (!ok) throw new Error(`${dirName}: invalid ${field} entry`);
    new RegExp(r.pattern);
    return { pattern: r.pattern, replace: r.replace };
  });
}

/** What yt-dlp tells of a video that its channel's link can be made from; as in the app. */
const CHANNEL_RULE_FIELDS = ["uploader_id", "uploader_url", "channel_id", "channel_url", "webpage_url"];

/** Where a video's channel is, by what yt-dlp tells of the video; mirrors validate_channel_rules in the app. */
function validateChannelRules(raw, dirName, kind, domains) {
  if (raw === undefined || raw === null) return [];
  if (kind !== "source") throw new Error(`${dirName}: channel_url_rules is only for sources`);
  const fail = (what) => new Error(`${dirName}: channel_url_rules ${what}`);
  if (!Array.isArray(raw) || raw.length > 4) throw fail("takes at most 4 rules");
  return validateUrlRules(raw, dirName, "channel_url_rules").map((r, i) => {
    const { from } = raw[i];
    if (!CHANNEL_RULE_FIELDS.includes(from)) throw fail(`needs "from" to be one of ${CHANNEL_RULE_FIELDS.join(", ")}`);
    if (!onDomains(new URL(r.replace.replaceAll("$", "")).hostname, domains)) throw fail("must lead to one of the domains");
    return { from, ...r };
  });
}

/** Smaller card thumbnails: a regular expression and its replacement. */
function validateThumbnailRules(raw, dirName) {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw) || raw.length > 4) throw new Error(`${dirName}: at most 4 card_thumbnail_rules`);
  return raw.map((r) => {
    const ok =
      r && typeof r.pattern === "string" && r.pattern.length > 0 && r.pattern.length <= 300 &&
      typeof r.replace === "string" && r.replace.startsWith("https://") && r.replace.length <= 200;
    if (!ok) throw new Error(`${dirName}: invalid card_thumbnail_rules entry`);
    new RegExp(r.pattern);
    return { pattern: r.pattern, replace: r.replace, ...(r.shorts ? { shorts: true } : {}) };
  });
}

const SETTING_TYPES = new Set(["text", "secret", "number", "toggle", "select"]);

/** Whether `a` (x.y.z) is lower than `b`. */
function versionBelow(a, b) {
  const pa = a.split(".").map(Number);
  const pb = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) {
    if (pa[i] !== pb[i]) return pa[i] < pb[i];
  }
  return false;
}

/** The settings form of a JS source, held to the rules the app checks
 * (src-tauri/src/plugins/settings.rs), so a bad one fails here first. */
function validateSettings(raw, dirName, isJs, minAppVersion) {
  if (raw === undefined) return [];
  const fail = (msg) => {
    throw new Error(`${dirName}: settings: ${msg}`);
  };
  if (!isJs) fail("only JS sources (main.js) can declare settings");
  if (versionBelow(minAppVersion, "0.2.1")) fail('settings need "min_app_version": "0.2.1" or newer');
  if (!Array.isArray(raw) || raw.length > 20) fail("must be a list of at most 20 fields");
  const text = (t, max, what) => {
    const all = typeof t === "string" ? [t] : t && typeof t === "object" ? Object.values(t) : null;
    if (!all || all.some((v) => typeof v !== "string") || all.every((v) => !v.trim()) || all.some((v) => [...v].length > max)) {
      fail(`${what} must be text of 1–${max} characters, or one per language`);
    }
  };
  const fits = (f, v) => {
    switch (f.type) {
      case "text":
        return typeof v === "string" && [...v].length <= 2000;
      case "toggle":
        return typeof v === "boolean";
      case "number":
        return typeof v === "number" && Number.isFinite(v) && !(f.min !== undefined && v < f.min) && !(f.max !== undefined && v > f.max);
      case "select":
        return typeof v === "string" && f.options.some((o) => o.value === v);
      default:
        return false;
    }
  };
  const seen = new Set();
  return raw.map((f) => {
    if (!f || typeof f !== "object") fail("each field must be an object");
    if (typeof f.key !== "string" || !/^[a-z0-9_]{1,32}$/.test(f.key)) fail(`key '${f.key}' must be 1–32 characters of a-z, 0-9 and _`);
    if (seen.has(f.key)) fail(`'${f.key}' is declared twice`);
    seen.add(f.key);
    if (!SETTING_TYPES.has(f.type)) fail(`'${f.key}' has an unknown type '${f.type}' (${[...SETTING_TYPES].join(", ")})`);
    text(f.label, 60, `label of '${f.key}'`);
    if (f.description !== undefined) text(f.description, 300, `description of '${f.key}'`);
    if (f.placeholder !== undefined && (typeof f.placeholder !== "string" || [...f.placeholder].length > 100)) fail(`placeholder of '${f.key}' is too long`);
    for (const b of ["min", "max"]) {
      if (f[b] !== undefined && !Number.isInteger(f[b])) fail(`${b} of '${f.key}' must be a whole number`);
    }
    if (f.type === "select") {
      if (!Array.isArray(f.options) || f.options.length < 1 || f.options.length > 50) fail(`'${f.key}' needs 1–50 options`);
      for (const o of f.options) {
        if (!o || typeof o.value !== "string") fail(`an option of '${f.key}' has no value`);
        text(o.label, 60, `an option label of '${f.key}'`);
      }
    }
    if (f.type === "secret" && f.default !== undefined) fail(`secret '${f.key}' cannot have a default`);
    if (f.default !== undefined && !fits(f, f.default)) fail(`the default of '${f.key}' does not fit it`);
    const out = { key: f.key, type: f.type, label: f.label };
    for (const k of ["description", "placeholder", "default", "options", "min", "max"]) {
      if (f[k] !== undefined) out[k] = f[k];
    }
    return out;
  });
}

function validateStringList(raw, dirName, field, isValid, max) {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw) || raw.length > max) {
    throw new Error(`${dirName}: '${field}' must be an array of at most ${max} items`);
  }
  for (const v of raw) {
    if (typeof v !== "string" || !isValid(v)) {
      throw new Error(`${dirName}: invalid ${field} entry '${v}'`);
    }
  }
  return [...raw];
}

function readJsMain(pkgDir, relPath, dirName, id) {
  const full = path.join(pkgDir, relPath);
  if (!fs.existsSync(full)) throw new Error(`${dirName}: missing ${relPath}`);
  const bytes = fs.readFileSync(full);
  // Users get the file from GitHub, where lines end with LF alone.
  if (bytes.includes("\r\n")) {
    throw new Error(`${dirName}: ${relPath} has Windows line endings, so its hash would not match the published file`);
  }
  if (bytes.length > MAX_SCRIPT_BYTES) throw new Error(`${dirName}: ${relPath} exceeds 2 MB`);
  const source = bytes.toString("utf8");
  try {
    new vm.Script(source, { filename: `${dirName}/${relPath}` });
  } catch (err) {
    throw new Error(`${dirName}: ${relPath} has a syntax error: ${err.message}`);
  }
  if (!/\bfunction\s+(search|recommend|resolve|related|collection|searchCollections|feed|captions)\s*\(/.test(source)) {
    throw new Error(`${dirName}: ${relPath} defines none of the functions the app calls`);
  }
  return {
    main_url: `${RAW_BASE_URL}/extensions/${id}/${relPath.split(path.sep).join("/")}`,
    main_sha256: crypto.createHash("sha256").update(bytes).digest("hex"),
  };
}

function readOptionalText(pkgDir, relPath, maxChars) {
  if (!relPath) return null;
  const full = path.join(pkgDir, relPath);
  if (!fs.existsSync(full)) return null;
  const text = fs.readFileSync(full, "utf8").replace(/\r\n/g, "\n").trim();
  if (text.length > maxChars) {
    throw new Error(`${path.basename(pkgDir)}: ${relPath} has ${text.length} characters, over the ${maxChars} allowed`);
  }
  return text;
}

function readSafeIconSvg(pkgDir, relPath, dirName) {
  const full = path.join(pkgDir, relPath ?? "icon.svg");
  if (!fs.existsSync(full)) return null;
  const raw = fs.readFileSync(full, "utf8").replace(/\r\n/g, "\n").trim();
  if (!raw.startsWith("<svg") || raw.length > 8192) {
    throw new Error(`${dirName}: icon.svg must start with <svg and be <= 8KB`);
  }
  const lower = raw.toLowerCase();
  if (
    lower.includes("<script") ||
    lower.includes("javascript:") ||
    lower.includes("foreignobject") ||
    /\son[a-z]+\s*=/.test(lower)
  ) {
    throw new Error(`${dirName}: icon.svg contains unsafe markup`);
  }
  return raw;
}

function validateLocalePack(raw, dirName) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error(`${dirName}: locale.json must be a JSON object`);
  }
  const code = String(raw.code ?? "").trim();
  if (!/^[a-zA-Z0-9-]{2,12}$/.test(code)) {
    throw new Error(`${dirName}: invalid locale code '${code}'`);
  }
  const name = String(raw.name ?? "").trim();
  if (!name || name.length > 40) {
    throw new Error(`${dirName}: invalid locale name`);
  }
  if (!raw.dict || typeof raw.dict !== "object" || Array.isArray(raw.dict)) {
    throw new Error(`${dirName}: locale.json must contain a 'dict' object`);
  }
  const dict = {};
  for (const [k, v] of Object.entries(raw.dict)) {
    if (typeof v !== "string" || v.trim().length === 0 || v.length > 300) {
      throw new Error(`${dirName}: invalid translation value for '${k}'`);
    }
    dict[k] = v;
  }
  if (Object.keys(dict).length === 0) {
    throw new Error(`${dirName}: locale dict must not be empty`);
  }
  return { locale_code: code, locale_name: name, locale_dict: dict };
}

function validateThemeVars(raw, dirName) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error(`${dirName}: theme.json must be a flat JSON object of CSS variables`);
  }
  const out = {};
  for (const [k, v] of Object.entries(raw)) {
    if (!/^--[a-z0-9-]{2,32}$/.test(k)) {
      throw new Error(`${dirName}: invalid CSS variable name '${k}'`);
    }
    // Nothing that loads (url(), image-set(), …) or could spell it (backslash escapes).
    if (
      typeof v !== "string" ||
      v.length === 0 ||
      v.length > 64 ||
      /[;{}<>\\]/.test(v) ||
      /(url|image|image-set|cross-fade|element|src)\s*\(/i.test(v)
    ) {
      throw new Error(`${dirName}: invalid CSS variable value for '${k}'`);
    }
    out[k] = v.trim();
  }
  if (Object.keys(out).length === 0) {
    throw new Error(`${dirName}: theme.json must define at least 1 CSS variable`);
  }
  return out;
}

// Mirrors the app (src-tauri/src/plugins/subtitle_style.rs).
const SUBTITLE_FONTS = new Set(["sans", "soft", "serif", "mono"]);
const SUBTITLE_COLOURS = new Set(["color", "background", "border", "outline", "shadow"]);
const SUBTITLE_NUMBERS = { weight: [400, 900], spacing: [0, 20], radius: [0, 100], outline_width: [0, 20], shadow_y: [0, 20], shadow_blur: [0, 80] };

/** A theme's subtitles.json: how subtitles look. */
function readSubtitleStyle(pkgDir, rel, dirName) {
  const raw = JSON.parse(fs.readFileSync(path.join(pkgDir, rel), "utf8"));
  const fail = (what) => {
    throw new Error(`${dirName}: ${rel}: ${what}`);
  };
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) fail("must be a JSON object");
  if (!raw.color) fail("color is required");
  for (const [k, v] of Object.entries(raw)) {
    if (SUBTITLE_COLOURS.has(k)) {
      if (typeof v !== "string" || !/^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(v)) fail(`${k} must be a colour like #ffcc00`);
    } else if (Object.hasOwn(SUBTITLE_NUMBERS, k)) {
      const [min, max] = SUBTITLE_NUMBERS[k];
      if (!Number.isInteger(v) || v < min || v > max) fail(`${k} must be a whole number from ${min} to ${max}`);
    } else if (k === "font") {
      if (!SUBTITLE_FONTS.has(v)) fail(`font must be one of ${[...SUBTITLE_FONTS].join(", ")}`);
    } else if (k === "italic") {
      if (typeof v !== "boolean") fail("italic must be true or false");
    } else fail(`unknown field '${k}'`);
  }
  if (raw.outline && !raw.outline_width) fail("outline needs an outline_width");
  return raw;
}

// Mirrors the app (src-tauri/src/plugins/decor.rs).
const DECOR_PLACES = new Set(["logo", "topbar", "sidebar", "ground", "window-top-left", "window-top-right", "window-bottom-left", "window-bottom-right"]);
const DECOR_MOTIONS = new Set(["none", "sway", "bob", "glow", "turn"]);

/** A theme's decor.json, with the pictures it names read from art/<name>.svg. */
function readDecor(pkgDir, rel, dirName) {
  const raw = JSON.parse(fs.readFileSync(path.join(pkgDir, rel), "utf8"));
  const fail = (what) => {
    throw new Error(`${dirName}: ${rel}: ${what}`);
  };
  const within = (what, n, min, max) => {
    if (!Number.isInteger(n) || n < min || n > max) fail(`${what} must be a whole number from ${min} to ${max}`);
  };
  const range = (what, r, min, max) => {
    if (!Array.isArray(r) || r.length !== 2) fail(`${what} must be [low, high]`);
    r.forEach((n) => within(what, n, min, max));
    if (r[0] > r[1]) fail(`${what} must go from low to high`);
  };
  const list = (name, max) => {
    const l = raw[name] ?? [];
    if (!Array.isArray(l) || l.length > max) fail(`${name} must be a list of at most ${max}`);
    return l;
  };
  const art = {};
  const use = (name) => {
    if (typeof name !== "string" || !/^[a-z0-9-]{1,24}$/.test(name)) fail(`invalid picture name '${name}'`);
    if (art[name]) return;
    const file = path.join(pkgDir, "art", `${name}.svg`);
    if (!fs.existsSync(file)) fail(`there is no art/${name}.svg`);
    const svg = fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n").trim();
    if (!svg.startsWith("<svg") || Buffer.byteLength(svg) > 128 * 1024 || /<script|javascript:|foreignobject/i.test(svg)) {
      fail(`art/${name}.svg must be a plain SVG of at most 128 KB`);
    }
    art[name] = svg;
  };

  const particles = list("particles", 4);
  for (const p of particles) {
    if (!Array.isArray(p.art) || p.art.length === 0) fail("particles need a picture");
    p.art.forEach(use);
    within("count", p.count, 1, 80);
    range("particle size", p.size, 2, 64);
    range("speed", p.speed, -200, 200);
    within("sway", p.sway ?? 0, 0, 100);
    within("spin", p.spin ?? 0, 0, 360);
    range("opacity", p.opacity ?? [60, 100], 0, 100);
  }
  const pieces = list("pieces", 12);
  for (const p of pieces) {
    use(p.art);
    if (String(p.place).startsWith("window-") && pieces.filter((x) => x.place === p.place).length > 1) fail("one picture for each corner of the window");
    if (!DECOR_PLACES.has(p.place)) fail(`unknown place '${p.place}'`);
    if (!DECOR_MOTIONS.has(p.motion ?? "none")) fail(`unknown motion '${p.motion}'`);
    within("piece size", p.size, 4, ["logo", "topbar"].includes(p.place) ? 32 : 240);
    within("y", p.y ?? 50, 0, 100);
    within("spread", p.spread ?? 0, 0, 400);
    if (p.root !== undefined) {
      if (!Array.isArray(p.root) || p.root.length !== 2) fail("root must be [x, y]");
      p.root.forEach((n) => within("root", n, 0, 100));
    }
    if (p.spread && p.place !== "sidebar") fail("only a picture in the sidebar can spread");
    within("x", p.x ?? 50, 0, 100);
    within("opacity", p.opacity ?? 100, 0, 100);
  }
  const passers = list("passers", 3);
  for (const p of passers) {
    use(p.art);
    within("passer size", p.size, 8, 160);
    range("seconds", p.seconds, 4, 120);
    range("every", p.every, 5, 3600);
    range("top", p.top, 0, 90);
  }
  if (Object.keys(art).length === 0 || Object.keys(art).length > 16) fail("uses 1 to 16 pictures");
  if (Object.values(art).reduce((n, svg) => n + Buffer.byteLength(svg), 0) > 320 * 1024) fail("the pictures are over 320 KB together");
  return { art, particles, pieces, passers };
}

function validatePackage(dirName, baseDir = extDir) {
  const pkgDir = path.join(baseDir, dirName);
  const manifestPath = path.join(pkgDir, "manifest.json");
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`${dirName}: missing manifest.json`);
  }
  const m = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  if (!m || typeof m !== "object") throw new Error(`${dirName}: invalid manifest JSON`);

  const id = String(m.id ?? "").trim();
  if (!/^[a-z0-9_-]{2,32}$/.test(id) || id === "local") {
    throw new Error(`${dirName}: invalid id '${id}'`);
  }
  if (id !== dirName) {
    throw new Error(`${dirName}: directory name must match id '${id}'`);
  }
  const name = String(m.name ?? "").trim();
  if (!name || name.length > 48) throw new Error(`${dirName}: invalid name`);
  const version = String(m.version ?? "").trim();
  if (!version || version.length > 20) throw new Error(`${dirName}: invalid version`);
  const author = String(m.author ?? "").trim();
  if (!author || author.length > 48) throw new Error(`${dirName}: invalid author`);
  const description = String(m.description ?? "").trim();
  if (!description || description.length > 200) throw new Error(`${dirName}: invalid description`);
  // The same in other languages, by language code.
  const description_i18n = m.description_i18n ?? {};
  if (typeof description_i18n !== "object" || Array.isArray(description_i18n) || Object.keys(description_i18n).length > 50) {
    throw new Error(`${dirName}: description_i18n must be one text per language code`);
  }
  for (const [lang, d] of Object.entries(description_i18n)) {
    if (!/^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(lang) || typeof d !== "string" || !d.trim() || [...d].length > 200) {
      throw new Error(`${dirName}: invalid description_i18n for '${lang}' (1–200 characters)`);
    }
  }

  const kind = String(m.kind ?? "source").trim();
  if (!VALID_KINDS.has(kind)) {
    throw new Error(`${dirName}: invalid kind '${kind}'`);
  }

  const schema_version = Number(m.schema_version ?? 1);
  if (!Number.isInteger(schema_version) || schema_version < 1 || schema_version > 10) {
    throw new Error(`${dirName}: invalid schema_version`);
  }
  const min_app_version = String(m.min_app_version ?? "0.1.0").trim();
  if (!/^\d+\.\d+\.\d+$/.test(min_app_version)) {
    throw new Error(`${dirName}: invalid min_app_version '${min_app_version}'`);
  }
  const license = String(m.license ?? "GPL-3.0").trim();
  if (!license || license.length > 32) {
    throw new Error(`${dirName}: invalid license`);
  }
  let homepage = null;
  if (m.homepage !== null && m.homepage !== undefined) {
    if (typeof m.homepage !== "string" || !m.homepage.startsWith("https://") || m.homepage.length > 200) {
      throw new Error(`${dirName}: invalid homepage '${m.homepage}'`);
    }
    homepage = m.homepage;
  }
  const tags = Array.isArray(m.tags) ? m.tags.map((t) => String(t).trim().toLowerCase()).filter(Boolean) : [];
  if (tags.length > 10) {
    throw new Error(`${dirName}: at most 10 tags allowed`);
  }
  const media_types = Array.isArray(m.media_types)
    ? m.media_types.map((t) => String(t).trim().toLowerCase())
    : kind === "source"
      ? ["video"]
      : [];
  for (const mt of media_types) {
    if (!VALID_MEDIA_TYPES.has(mt)) {
      throw new Error(`${dirName}: invalid media_type '${mt}'`);
    }
  }
  if (kind === "source" && media_types.length === 0) {
    throw new Error(`${dirName}: source extension must declare at least 1 media_type`);
  }
  let color_scheme = null;
  if (kind === "theme") {
    color_scheme = String(m.color_scheme ?? "dark").trim().toLowerCase();
    if (!VALID_COLOR_SCHEMES.has(color_scheme)) {
      throw new Error(`${dirName}: invalid color_scheme '${color_scheme}'`);
    }
  }

  const domains = Array.isArray(m.domains) ? m.domains : [];
  if (kind === "source" && (domains.length === 0 || domains.length > 10)) {
    throw new Error(`${dirName}: source extensions must declare 1..10 domains`);
  }
  for (const d of domains) {
    if (typeof d !== "string" || !/^[a-z0-9.-]{3,}$/.test(d) || !d.includes(".")) {
      throw new Error(`${dirName}: invalid domain '${d}'`);
    }
  }

  let search_prefix = null;
  if (m.search_prefix !== null && m.search_prefix !== undefined) {
    if (typeof m.search_prefix !== "string" || !/^[a-z0-9_]{2,24}$/.test(m.search_prefix)) {
      throw new Error(`${dirName}: invalid search_prefix '${m.search_prefix}'`);
    }
    search_prefix = m.search_prefix;
  }

  let login_url = null;
  if (m.login_url !== null && m.login_url !== undefined) {
    if (typeof m.login_url !== "string" || !m.login_url.startsWith("https://") || m.login_url.length > 200) {
      throw new Error(`${dirName}: invalid login_url '${m.login_url}'`);
    }
    login_url = m.login_url;
  }
  // Mirrors the app: the cookie the site sets once the user is signed in.
  let login_cookie = null;
  if (m.login_cookie !== null && m.login_cookie !== undefined) {
    if (typeof m.login_cookie !== "string" || !/^[A-Za-z0-9._-]{1,64}$/.test(m.login_cookie) || !login_url) {
      throw new Error(`${dirName}: login_cookie must be a cookie name and needs a login_url`);
    }
    login_cookie = m.login_cookie;
  }

  const contributes = m.contributes && typeof m.contributes === "object" ? m.contributes : {};
  const readme = readOptionalText(pkgDir, contributes.readme ?? "README.md", 4000);
  const changelog = readOptionalText(pkgDir, contributes.changelog ?? "CHANGELOG.md", 2000);
  const icon_svg = readSafeIconSvg(pkgDir, contributes.icon ?? "icon.svg", dirName);

  const isHost = (h) => /^[a-z0-9.-]{3,253}$/.test(h) && h.includes(".");
  const permissions = validateStringList(m.permissions, dirName, "permissions", (p) => VALID_PERMISSIONS.has(p), 4);
  const hosts = validateStringList(m.hosts, dirName, "hosts", isHost, 20);
  const platforms = validateStringList(m.platforms, dirName, "platforms", (p) => VALID_PLATFORMS.has(p), 2);
  const mainRel = contributes.main ?? (fs.existsSync(path.join(pkgDir, "main.js")) ? "main.js" : null);
  let js = null;
  if (mainRel) {
    if (kind !== "source" && kind !== "captions") throw new Error(`${dirName}: only sources and captions may ship main.js`);
    js = readJsMain(pkgDir, mainRel, dirName, id);
  } else if (permissions.length > 0 || hosts.length > 0) {
    throw new Error(`${dirName}: permissions/hosts are only allowed for JS plugins (main.js)`);
  }

  // Mirrors the app: links belong to sources, where captions connect goes in `hosts`.
  if (kind === "captions") {
    if (!js || domains.length > 0 || hosts.length === 0) throw new Error(`${dirName}: a captions extension needs main.js and hosts, and has no domains`);
    if (versionBelow(min_app_version, "0.5.0")) throw new Error(`${dirName}: captions need "min_app_version": "0.5.0" or newer`);
  }

  // Mirrors the app: requests as the user need a sign-in the app knows of.
  if (permissions.includes("account")) {
    if (!permissions.includes("network") || !login_cookie) throw new Error(`${dirName}: the "account" permission needs "network" and a login_cookie`);
    if (versionBelow(min_app_version, "0.2.1")) throw new Error(`${dirName}: the "account" permission needs "min_app_version": "0.2.1" or newer`);
  }
  const feed_needs_login = m.feed_needs_login === true;
  if (feed_needs_login && !permissions.includes("account")) {
    throw new Error(`${dirName}: feed_needs_login needs the "account" permission (a yt-dlp source uses ytdlp.feed_needs_login)`);
  }

  const settings = validateSettings(m.settings, dirName, Boolean(js), min_app_version);
  const ytdlp = validateYtdlpOptions(m.ytdlp, dirName, kind, domains, Boolean(js));
  const card_thumbnail_rules = validateThumbnailRules(m.card_thumbnail_rules, dirName);
  const canonical_url_rules = validateUrlRules(m.canonical_url_rules, dirName);
  const channel_url_rules = validateChannelRules(m.channel_url_rules, dirName, kind, domains);
  const shortFields = validateShortFields(m, dirName);
  const stream_headers = validateStreamHeaders(m.stream_headers, dirName, m.kind ?? "source");

  let theme_vars = null;
  if (kind === "theme") {
    const themeFile = path.join(pkgDir, contributes.theme ?? "theme.json");
    if (fs.existsSync(themeFile)) {
      theme_vars = validateThemeVars(JSON.parse(fs.readFileSync(themeFile, "utf8")), dirName);
    } else if (contributes.theme) {
      throw new Error(`${dirName}: missing ${contributes.theme}`);
    }
  }
  let subtitle_style = null;
  const subtitlesRel = contributes.subtitles ?? (fs.existsSync(path.join(pkgDir, "subtitles.json")) ? "subtitles.json" : null);
  if (subtitlesRel) {
    if (kind !== "theme") throw new Error(`${dirName}: only themes may ship subtitles.json`);
    subtitle_style = readSubtitleStyle(pkgDir, subtitlesRel, dirName);
  }
  if (kind === "theme" && !theme_vars && !subtitle_style) {
    throw new Error(`${dirName}: a theme needs theme.json, subtitles.json or both`);
  }
  let decor = null;
  const decorRel = contributes.decor ?? (fs.existsSync(path.join(pkgDir, "decor.json")) ? "decor.json" : null);
  if (decorRel) {
    if (kind === "theme" && !theme_vars) throw new Error(`${dirName}: decor.json needs a theme.json`);
    if (kind !== "theme") throw new Error(`${dirName}: only themes may ship decor.json`);
    decor = readDecor(pkgDir, decorRel, dirName);
  }

  let locale_code = null;
  let locale_name = null;
  let locale_dict = null;
  if (kind === "language") {
    const localeFile = path.join(pkgDir, contributes.language ?? "locale.json");
    if (!fs.existsSync(localeFile)) {
      throw new Error(`${dirName}: language extension missing locale.json`);
    }
    const loc = validateLocalePack(JSON.parse(fs.readFileSync(localeFile, "utf8")), dirName);
    locale_code = loc.locale_code;
    locale_name = loc.locale_name;
    locale_dict = loc.locale_dict;
  }

  return {
    schema_version,
    min_app_version,
    id,
    name,
    version,
    author,
    license,
    homepage,
    kind,
    description,
    ...(Object.keys(description_i18n).length > 0 ? { description_i18n } : {}),
    tags,
    media_types,
    color_scheme,
    domains,
    search_prefix,
    login_url,
    ...(login_cookie ? { login_cookie } : {}),
    icon_svg,
    readme,
    changelog,
    theme_vars,
    locale_code,
    locale_name,
    locale_dict,
    // Only JS plugins / platform-limited packages carry these, so older entries stay byte-identical.
    ...(js ? { ...js, permissions, hosts } : {}),
    ...(decor ? { decor } : {}),
    ...(subtitle_style ? { subtitle_style } : {}),
    ...(feed_needs_login ? { feed_needs_login } : {}),
    ...(platforms.length > 0 ? { platforms } : {}),
    ...(settings.length > 0 ? { settings } : {}),
    ...(ytdlp ? { ytdlp } : {}),
    ...(card_thumbnail_rules.length > 0 ? { card_thumbnail_rules } : {}),
    ...shortFields,
    ...(stream_headers ? { stream_headers } : {}),
    ...(canonical_url_rules.length > 0 ? { canonical_url_rules } : {}),
    ...(channel_url_rules.length > 0 ? { channel_url_rules } : {}),
  };
}

const dirs = fs
  .readdirSync(extDir, { withFileTypes: true })
  .filter((e) => e.isDirectory())
  .map((e) => e.name)
  .sort();

const seenIds = new Set();
const manifests = [];

for (const dir of dirs) {
  const valid = validatePackage(dir);
  if (seenIds.has(valid.id)) {
    throw new Error(`Duplicate extension id: ${valid.id}`);
  }
  seenIds.add(valid.id);
  manifests.push(valid);
}

const examples = fs.existsSync(examplesDir)
  ? fs.readdirSync(examplesDir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name).sort()
  : [];
for (const dir of examples) validatePackage(dir, examplesDir);
if (examples.length > 0) console.log(`Checked ${examples.length} example extension(s): ${examples.join(", ")}.`);

const nextJson = JSON.stringify(manifests, null, 2) + "\n";

if (checkOnly) {
  const current = fs.existsSync(outPath) ? fs.readFileSync(outPath, "utf8") : "";
  if (current.replace(/\r\n/g, "\n") !== nextJson) {
    console.error("registry.json is out of date! Run: node scripts/build-registry.mjs");
    process.exit(1);
  }
  console.log(`Validated ${manifests.length} extension packages successfully.`);
} else {
  fs.writeFileSync(outPath, nextJson, "utf8");
  console.log(`Generated registry.json with ${manifests.length} extension packages.`);
}
