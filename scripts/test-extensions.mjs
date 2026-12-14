import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const root = path.resolve(import.meta.dirname, "..");
const registryPath = path.join(root, "registry.json");
const liveMode = process.argv.includes("--live");

const manifests = JSON.parse(fs.readFileSync(registryPath, "utf8"));
const sourceManifests = manifests.filter((m) => (m.kind ?? "source") === "source");
const themeManifests = manifests.filter((m) => m.kind === "theme");
const langManifests = manifests.filter((m) => m.kind === "language");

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

// 2. Verify every theme extension has valid CSS variables
for (const m of themeManifests) {
  if (!m.theme_vars || Object.keys(m.theme_vars).length === 0) {
    throw new Error(`Theme extension '${m.id}' has no theme_vars`);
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
  nicosearch: "nicovideo:search",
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

// 4. Optional live smoke test (--live) — test all searchable sources and report summary
if (liveMode) {
  let passed = 0;
  let failed = 0;
  for (const m of ytdlpManifests) {
    if (!m.search_prefix) continue;
    const query = `${m.search_prefix}1:music`;
    try {
      const out = execFileSync(
        "yt-dlp",
        ["--dump-json", "--flat-playlist", "--no-warnings", query],
        { encoding: "utf8", timeout: 25000, stdio: ["ignore", "pipe", "pipe"] },
      );
      const firstLine = out.split(/\r?\n/).find((l) => l.trim().startsWith("{"));
      if (!firstLine) {
        console.error(`[FAIL] Live search (${m.id}): no JSON results for '${query}'`);
        failed++;
        continue;
      }
      const parsed = JSON.parse(firstLine);
      console.log(`[PASS] Live search (${m.id}): "${parsed.title ?? parsed.id}"`);
      passed++;
    } catch (err) {
      const msg = String(err.stderr || err.message || err).split(/\r?\n/)[0];
      console.error(`[FAIL] Live search (${m.id}): ${msg}`);
      failed++;
    }
  }
  console.log(`Live smoke summary: ${passed} passed, ${failed} failed.`);
  if (failed > 0) process.exit(1);
}
