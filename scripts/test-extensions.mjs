import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { execFileSync } from "node:child_process";

const root = path.resolve(import.meta.dirname, "..");
const registryPath = path.join(root, "registry.json");
const liveMode = process.argv.includes("--live");

const manifests = JSON.parse(fs.readFileSync(registryPath, "utf8"));
const sourceManifests = manifests.filter((m) => (m.kind ?? "source") === "source");
const themeManifests = manifests.filter((m) => m.kind === "theme");
const langManifests = manifests.filter((m) => m.kind === "language");
const captionManifests = manifests.filter((m) => m.kind === "captions");

// 1. Ensure no domain overlaps across different source extensions
const domainOwner = new Map();
for (const m of sourceManifests) {
  for (const d of m.domains) {
    if (domainOwner.has(d)) {
      throw new Error(`Duplicate domain '${d}' claimed by both '${domainOwner.get(d)}' and '${m.id}'`);
    }
    domainOwner.set(d, m.id);
  }
}
console.log(
  `[PASS] Domain uniqueness check (${domainOwner.size} domains across ${sourceManifests.length} source extensions)`,
);

// 2. Verify every theme extension has colours, a subtitle style or both
for (const m of themeManifests) {
  if (Object.keys(m.theme_vars ?? {}).length === 0 && !m.subtitle_style) {
    throw new Error(`Theme extension '${m.id}' has neither theme_vars nor a subtitle_style`);
  }
}
console.log(`[PASS] Theme package validation (${themeManifests.length} theme extensions)`);

// 2b. Verify every language extension has valid locale metadata and translations
for (const m of langManifests) {
  if (!m.locale_code || !m.locale_name || !m.locale_dict || Object.keys(m.locale_dict).length === 0) {
    throw new Error(`Language extension '${m.id}' has incomplete locale data`);
  }
}
console.log(`[PASS] Language package validation (${langManifests.length} language extensions)`);

// 2c. Verify every captions extension plans a connection to its own hosts, and
// asks for its key when it has none
for (const m of captionManifests) {
  const run = (settings) => {
    const annn = { settings: { get: (k) => settings[k] }, log() {} };
    const context = vm.createContext({ annn });
    vm.runInContext(fs.readFileSync(path.join(root, "extensions", m.id, "main.js"), "utf8"), context);
    return context;
  };
  const secrets = (m.settings ?? []).filter((f) => f.type === "secret");
  const filled = run(Object.fromEntries(secrets.map((f) => [f.key, "a key&"])));
  const plan = filled.captions({ lang: "vi" });
  const url = new URL(plan.url);
  if (url.protocol !== "wss:" || !m.hosts.includes(url.hostname)) throw new Error(`Captions '${m.id}' connect outside their hosts`);
  if (!plan.audio.includes("{audio}") || !plan.lang) throw new Error(`Captions '${m.id}' have an incomplete plan`);
  if (typeof filled.captionsRead !== "function") throw new Error(`Captions '${m.id}' have no captionsRead()`);
  if (secrets.length > 0) {
    let asked = false;
    try {
      run({}).captions({ lang: "vi" });
    } catch (e) {
      asked = JSON.parse(e.message).err === "captions.noKey";
    }
    if (!asked) throw new Error(`Captions '${m.id}' do not ask for their key`);
  }
}
console.log(`[PASS] Captions package validation (${captionManifests.length} captions extensions)`);

// 3. Verify every source extension & search_prefix maps to a real yt-dlp extractor
let extractorsRaw = "";
try {
  extractorsRaw = execFileSync("yt-dlp", ["--list-extractors"], { encoding: "utf8" });
} catch (err) {
  throw new Error(`yt-dlp is required to run extension extractor checks: ${err.message}`);
}

const extractors = extractorsRaw
  .split(/\r?\n/)
  .map((l) => l.trim().toLowerCase())
  .filter(Boolean);

const SEARCH_EXTRACTOR_MAP = {
  ytsearch: "youtube:search",
  bilisearch: "bilibilisearch",
  scsearch: "soundcloud:search",
};

// JS plugins bring their own code instead of relying on a yt-dlp extractor.
const ytdlpManifests = sourceManifests.filter((m) => !m.main_url);
const jsManifests = sourceManifests.filter((m) => m.main_url);
for (const m of jsManifests) {
  if (!/^[0-9a-f]{64}$/.test(m.main_sha256 ?? "")) {
    throw new Error(`JS extension '${m.id}' is missing a valid main_sha256`);
  }
}
console.log(`[PASS] JS plugin metadata (${jsManifests.length} JS source extensions)`);

for (const m of ytdlpManifests) {
  const hasMatch = extractors.some(
    (ex) => ex === m.id || ex.startsWith(`${m.id}:`) || ex.includes(m.id),
  );
  if (!hasMatch) {
    throw new Error(`No yt-dlp extractor found matching extension id '${m.id}'`);
  }
  if (m.search_prefix) {
    const expected = SEARCH_EXTRACTOR_MAP[m.search_prefix] ?? m.search_prefix;
    const hasSearch = extractors.some((ex) => ex === expected || ex.includes(expected));
    if (!hasSearch) {
      throw new Error(
        `No yt-dlp search extractor found for '${m.id}' search_prefix '${m.search_prefix}'`,
      );
    }
  }
}
console.log(
  `[PASS] yt-dlp extractor & search_prefix verification for all ${ytdlpManifests.length} yt-dlp source extensions`,
);

// 4. Optional live smoke test (--live) — one search on every source that can.
// A site that refuses this computer (often a CI server's address) is told
// apart from a search that is broken: only the second one fails.
const BLOCKED = /HTTP Error (403|412|429)|status (403|412|429)/;

function searchWithYtdlp(m) {
  const out = execFileSync("yt-dlp", ["--dump-json", "--flat-playlist", "--no-warnings", `${m.search_prefix}1:music`], {
    encoding: "utf8",
    timeout: 25000,
    stdio: ["ignore", "pipe", "pipe"],
  });
  const line = out.split(/\r?\n/).find((l) => l.trim().startsWith("{"));
  return line ? JSON.parse(line) : null;
}

/** Runs the script's own search(), its requests made by curl: as in the app, they return at once. */
async function searchWithScript(m) {
  const getJson = (url) => {
    const out = execFileSync("curl", ["-sSL", "--max-time", "25", "-g", "-w", "\n%{http_code}", new URL(url).href], { encoding: "utf8" });
    const cut = out.lastIndexOf("\n");
    const status = out.slice(cut + 1);
    if (!status.startsWith("2")) throw new Error(`status ${status} from ${new URL(url).hostname}`);
    return JSON.parse(out.slice(0, cut));
  };
  const context = vm.createContext({ annn: { http: { getJson }, account: { signedIn: false }, log() {} } });
  vm.runInContext(fs.readFileSync(path.join(root, "extensions", m.id, "main.js"), "utf8"), context);
  if (typeof context.search !== "function") return undefined;
  const items = await context.search("music", { limit: 3, offset: 0 });
  const first = items[0];
  if (typeof context.suggest === "function") {
    const words = await context.suggest("music", { limit: 3 });
    if (!words.length || words.some((w) => typeof w !== "string")) throw new Error("suggest() offers no words for 'music'");
  }
  if (first && !(first.title && /^https:/.test(first.url))) throw new Error("a result without a title or link");
  return first ?? null;
}

if (liveMode) {
  const count = { passed: 0, failed: 0, blocked: 0 };
  for (const m of sourceManifests) {
    if (!m.main_url && !m.search_prefix) continue;
    try {
      const found = m.main_url ? await searchWithScript(m) : searchWithYtdlp(m);
      if (found === undefined) continue;
      if (!found) throw new Error("no results for 'music'");
      console.log(`[PASS] Live search (${m.id}): "${found.title ?? found.id}"`);
      count.passed++;
    } catch (err) {
      const text = String(err.stderr || err.message || err);
      const blocked = BLOCKED.test(text);
      console.error(`[${blocked ? "BLOCKED" : "FAIL"}] Live search (${m.id}): ${text.split(/\r?\n/)[0]}`);
      count[blocked ? "blocked" : "failed"]++;
    }
  }
  console.log(`Live smoke summary: ${count.passed} passed, ${count.failed} failed, ${count.blocked} refused this computer.`);
  if (count.failed > 0) process.exit(1);
}
