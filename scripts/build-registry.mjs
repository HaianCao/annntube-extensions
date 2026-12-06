import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const extDir = path.join(root, "extensions");
const outPath = path.join(root, "registry.json");
const checkOnly = process.argv.includes("--check");

const VALID_KINDS = new Set(["source", "theme", "language"]);
const VALID_MEDIA_TYPES = new Set(["video", "short", "audio"]);
const VALID_COLOR_SCHEMES = new Set(["dark", "light"]);

function readOptionalText(pkgDir, relPath, maxChars) {
  if (!relPath) return null;
  const full = path.join(pkgDir, relPath);
  if (!fs.existsSync(full)) return null;
  return fs.readFileSync(full, "utf8").replace(/\r\n/g, "\n").trim().slice(0, maxChars);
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
    if (typeof v !== "string" || v.length === 0 || v.length > 64 || /[;{}<>]/.test(v)) {
      throw new Error(`${dirName}: invalid CSS variable value for '${k}'`);
    }
    out[k] = v.trim();
  }
  if (Object.keys(out).length === 0) {
    throw new Error(`${dirName}: theme.json must define at least 1 CSS variable`);
  }
  return out;
}

function validatePackage(dirName) {
  const pkgDir = path.join(extDir, dirName);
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

  const contributes = m.contributes && typeof m.contributes === "object" ? m.contributes : {};
  const readme = readOptionalText(pkgDir, contributes.readme ?? "README.md", 4000);
  const changelog = readOptionalText(pkgDir, contributes.changelog ?? "CHANGELOG.md", 2000);
  const icon_svg = readSafeIconSvg(pkgDir, contributes.icon ?? "icon.svg", dirName);

  let theme_vars = null;
  if (kind === "theme") {
    const themeFile = path.join(pkgDir, contributes.theme ?? "theme.json");
    if (!fs.existsSync(themeFile)) {
      throw new Error(`${dirName}: theme extension missing theme.json`);
    }
    theme_vars = validateThemeVars(JSON.parse(fs.readFileSync(themeFile, "utf8")), dirName);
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
    tags,
    media_types,
    color_scheme,
    domains,
    search_prefix,
    login_url,
    icon_svg,
    readme,
    changelog,
    theme_vars,
    locale_code,
    locale_name,
    locale_dict,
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
