// What the app gives an extension's script, for the tests: the `annn` object
// and the web classes, with the app's own limits (declared permissions and
// domains, redirects, time). Keep it in step with the app's
// `src-tauri/src/plugins/js.rs` and `jsutil.rs`.
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const PARALLEL = 6;
const MAX_REDIRECTS = 5;
const MAX_REQUESTS = 60;
const MAX_BYTES = 8 * 1024 * 1024;
const CALL_TIMEOUT = 20_000;

const hostAllowed = (host, domains) => domains.some((d) => host === d || host.endsWith(`.${d}`));

function checkUrl(url, allowed) {
  if (!/^https?:$/.test(url.protocol)) throw new Error("Only http and https URLs are supported");
  if (!hostAllowed(url.hostname, allowed)) {
    throw new Error(`The plugin may not reach '${url.hostname}' (only: ${allowed.join(", ")})`);
  }
}

async function send(req, allowed, deadline) {
  let url = new URL(req.url.trim());
  let method = (req.method ?? "GET").toUpperCase();
  if (!["GET", "POST", "HEAD"].includes(method)) throw new Error(`Unsupported HTTP method: ${method}`);
  let body = req.bodyBase64 != null ? Buffer.from(req.bodyBase64, "base64") : (req.body ?? undefined);
  const timeout = Math.min(Math.max(req.timeoutMs ?? 15_000, 500), 20_000);
  const headers = new Headers({ "User-Agent": "AnnnTube/test" });
  for (const [k, v] of Object.entries(req.headers ?? {})) headers.set(k, v);

  for (let hops = 0; ; hops++) {
    if (hops > MAX_REDIRECTS) throw new Error("Too many redirects");
    checkUrl(url, allowed);
    const remaining = deadline - Date.now();
    if (remaining <= 0) throw new Error("The plugin ran out of time");
    const signal = AbortSignal.timeout(Math.min(timeout, remaining));
    const resp = await fetch(url, { method, headers, body, redirect: "manual", signal });
    const next = resp.status >= 300 && resp.status < 400 && resp.headers.get("location");
    if (next) {
      await resp.body?.cancel();
      if (resp.status === 303 || ((resp.status === 301 || resp.status === 302) && method === "POST")) {
        method = "GET";
        body = undefined;
      }
      url = new URL(next, url);
      continue;
    }
    const bytes = Buffer.from(await resp.arrayBuffer());
    if (bytes.length > MAX_BYTES) throw new Error("The response is larger than 8 MB");
    return {
      status: resp.status,
      url: url.href,
      headers: Object.fromEntries(resp.headers),
      body: bytes.toString(req.responseType === "base64" ? "base64" : "utf8"),
    };
  }
}

/** The requests of `list`, a few at a time, answered in order; one that fails is `{status: 0, error}`. */
async function sendAll({ list, allowed, deadline }) {
  const out = [];
  for (let i = 0; i < list.length; i += PARALLEL) {
    const batch = list.slice(i, i + PARALLEL).map((req) =>
      send(req, allowed, deadline).catch((e) => ({
        status: 0,
        error: `Request failed: ${e.message}${e.cause ? `: ${e.cause.message}` : ""}`,
      })),
    );
    out.push(...(await Promise.all(batch)));
  }
  return out;
}

/** What a script reads before the user has changed any setting. */
function defaultSettings(fields = []) {
  const empty = { text: "", secret: "", toggle: false };
  return Object.fromEntries(
    fields.map((f) => [f.key, f.default ?? empty[f.type]]).filter(([, value]) => value !== undefined),
  );
}

/**
 * A context to run the script of the extension `manifest` in, for one call,
 * signed out. The status of every answer is added to `statuses`.
 */
export function appContext(manifest, { settings = {}, statuses = [] } = {}) {
  const permissions = manifest.permissions ?? [];
  const allowed = [...(manifest.domains ?? []), ...(manifest.hosts ?? [])].map((d) => d.toLowerCase());
  const values = { ...defaultSettings(manifest.settings), ...settings };
  const deadline = Date.now() + CALL_TIMEOUT;
  const stored = new Map();
  let requests = 0;

  // In the app requests return at once, so they are made in a second process
  // that this one waits for.
  const ask = (list) => {
    if (!permissions.includes("network")) throw new Error("The plugin has not declared the 'network' permission");
    for (const o of list) {
      if (o.account) throw new Error("The user is not signed in, or the plugin has not declared the 'account' permission");
    }
    requests += list.length;
    if (requests > MAX_REQUESTS) throw new Error("The plugin sent too many requests in one call");
    const out = execFileSync(process.execPath, [fileURLToPath(import.meta.url), "--send"], {
      input: JSON.stringify({ list, allowed, deadline }),
      encoding: "utf8",
      maxBuffer: 1024 * 1024 * 1024,
      timeout: CALL_TIMEOUT + 10_000,
    });
    const answers = JSON.parse(out);
    statuses.push(...answers.map((a) => a.status));
    return answers;
  };
  const asOptions = (o) => (typeof o === "string" ? { url: o } : (o ?? {}));
  const http = {
    request(opts) {
      const [answer] = ask([asOptions(opts)]);
      if (answer.status === 0) throw new Error(answer.error);
      return answer;
    },
    get: (url, opts) => http.request({ ...opts, url, method: "GET" }),
    requestAll(list) {
      if (!Array.isArray(list)) throw new Error("requestAll() takes an array of requests");
      return ask(list.map(asOptions));
    },
    getJson(url, opts) {
      const r = http.get(url, opts);
      if (r.status < 200 || r.status >= 300) throw new Error(`status ${r.status} from ${new URL(url).hostname}`);
      return JSON.parse(r.body);
    },
  };
  const mayStore = () => {
    if (!permissions.includes("storage")) throw new Error("The plugin has not declared the 'storage' permission");
  };
  const storage = {
    get(key) {
      mayStore();
      const raw = stored.get(String(key));
      return raw === undefined ? undefined : JSON.parse(raw);
    },
    set(key, value) {
      mayStore();
      stored.set(String(key), JSON.stringify(value ?? null));
    },
    remove(key) {
      mayStore();
      stored.delete(String(key));
    },
  };
  const log = () => {};
  const annn = {
    settings: { get: (key) => values[String(key)], all: () => ({ ...values }) },
    account: { signedIn: false },
    http,
    storage,
    log,
    base64: {
      encode: (s) => Buffer.from(String(s)).toString("base64"),
      decode: (s) => Buffer.from(String(s), "base64").toString("utf8"),
    },
    crypto: {
      sha256: (s) => crypto.createHash("sha256").update(String(s)).digest("hex"),
      hmacSha256: (key, s) => crypto.createHmac("sha256", String(key)).update(String(s)).digest("hex"),
    },
    pluginId: manifest.id,
  };
  const console = { log, info: log, warn: log, error: log, debug: log };
  return vm.createContext({ annn, console, URL, URLSearchParams, atob, btoa });
}

if (process.argv[1] === fileURLToPath(import.meta.url) && process.argv[2] === "--send") {
  let input = "";
  for await (const chunk of process.stdin.setEncoding("utf8")) input += chunk;
  process.stdout.write(JSON.stringify(await sendAll(JSON.parse(input))));
}
