// Checks every language pack against the app's English strings
// (locale-reference.json, written by AnnnTube's
// scripts/export-locale-reference.mjs):
//
// - a key the app does not have fails (a typo, or a string the app dropped);
// - a translation whose {placeholders} differ from the English fails, since
//   the app would show a raw {name} or leave a value out;
// - a text left the same as the English is listed, to look at: some words are
//   the same in both languages, others were forgotten;
// - what is not translated yet is listed: the app shows English there.
//
//   node scripts/check-locales.mjs            # summary
//   node scripts/check-locales.mjs --missing  # also print the missing keys with their English

import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const extDir = path.join(root, "extensions");
const showMissing = process.argv.includes("--missing");

const ref = JSON.parse(fs.readFileSync(path.join(root, "locale-reference.json"), "utf8"));
const strings = ref.strings;
const keys = Object.keys(strings);
const placeholders = (s) => [...new Set(s.match(/\{\w+\}/g) ?? [])].sort().join(" ");

// Strings the app dropped after a version people still use: a pack keeps
// them until the next version is out.
const RELEASED = new Set([
  "app.toastDlError",
  "card.savedOn",
  "err.compress.ended",
  "err.ffmpeg.process",
  "err.subtitle.copy",
  "ext.disconnect",
  "ext.linkedAs",
  "ext.notLinked",
  "player.webgpuOff",
  "source.local",
]);

// Names, which no language translates.
const SAME_EVERYWHERE = new Set(["theme.annn-studio", "dialog.ok"]);

let failed = false;
for (const dir of fs.readdirSync(extDir).sort()) {
  const manifestPath = path.join(extDir, dir, "manifest.json");
  if (!fs.existsSync(manifestPath)) continue;
  const m = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  if (m.kind !== "language") continue;
  const file = path.join(extDir, dir, m.contributes?.language ?? "locale.json");
  const dict = JSON.parse(fs.readFileSync(file, "utf8")).dict ?? {};

  const errors = [];
  for (const [k, v] of Object.entries(dict)) {
    if (RELEASED.has(k) && !(k in strings)) continue;
    if (!(k in strings)) errors.push(`'${k}' is not a string of the app`);
    else if (placeholders(v) !== placeholders(strings[k])) {
      errors.push(`'${k}' has ${placeholders(v) || "no placeholders"} but the English has ${placeholders(strings[k]) || "none"}`);
    }
  }
  const missing = keys.filter((k) => !(k in dict));
  const done = keys.length - missing.length;
  const pct = ((done / keys.length) * 100).toFixed(1);
  console.log(`${errors.length ? "[FAIL]" : "[PASS]"} ${dir}: ${done}/${keys.length} strings translated (${pct}%) for app ${ref.app_version}`);
  for (const e of errors) console.log(`  - ${e}`);
  if (missing.length) {
    console.log(`  ${missing.length} not translated yet (shown in English)${showMissing ? ":" : "; --missing lists them"}`);
    if (showMissing) for (const k of missing) console.log(`    "${k}": ${JSON.stringify(strings[k])}`);
  }
  const same = keys.filter((k) => dict[k] === strings[k] && !SAME_EVERYWHERE.has(k));
  if (same.length) console.log(`  the same as the English: ${same.map((k) => `${k} (${strings[k]})`).join(", ")}`);
  failed ||= errors.length > 0;
}
if (failed) process.exit(1);
