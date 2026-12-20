// Signs registry.json, so AnnnTube installs and updates extensions only from
// a list the release key signed (see verify_registry in the app's
// src-tauri/src/plugins/registry.rs).
//
//   node scripts/sign-registry.mjs [--key <file>]   sign registry.json -> registry.json.sig
//   node scripts/sign-registry.mjs --check          check registry.json.sig (no private key needed)
//
// The private key is the AnnnTube release key, kept on the release maker's
// computer (by default ~/.annntube/update-signing-key.pem), never in this
// repository. Run `npm run build`, then sign, then commit both files: an
// unsigned or stale registry.json fails `npm test`, and the app refuses it.
//
// What is signed is the text of registry.json with LF line endings, after
// a context line that keeps this signature from passing for anything else
// the same key signs.
import { createPrivateKey, createPublicKey, sign, verify } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

// Must match REGISTRY_SIGNING_CONTEXT and UPDATE_PUBLIC_KEY in the app.
const CONTEXT = "AnnnTube extension registry v1\n";
const PUBLIC_KEY_HEX = "27fa4eb50fe7dd29fe3f34a0e0e82473b4c6278a117599b7851e84f45081a459";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const registryPath = join(root, "registry.json");
const sigPath = join(root, "registry.json.sig");
const args = process.argv.slice(2);

function message() {
  const text = readFileSync(registryPath, "utf8").replace(/\r\n/g, "\n");
  return Buffer.from(CONTEXT + text, "utf8");
}

function publicKey() {
  // An Ed25519 public key as SPKI DER: a fixed 12-byte prefix, then the key.
  const der = Buffer.concat([Buffer.from("302a300506032b6570032100", "hex"), Buffer.from(PUBLIC_KEY_HEX, "hex")]);
  return createPublicKey({ key: der, format: "der", type: "spki" });
}

if (args.includes("--check")) {
  if (!existsSync(sigPath)) {
    console.error("registry.json.sig is missing: run `npm run sign` with the release key.");
    process.exit(1);
  }
  const sig = Buffer.from(readFileSync(sigPath, "utf8").trim(), "hex");
  if (sig.length !== 64 || !verify(null, message(), publicKey(), sig)) {
    console.error("registry.json.sig does not match registry.json: run `npm run build`, then `npm run sign`.");
    process.exit(1);
  }
  console.log("[PASS] registry.json is signed by the release key");
} else {
  const i = args.indexOf("--key");
  const keyFile = i >= 0 ? args[i + 1] : join(homedir(), ".annntube", "update-signing-key.pem");
  if (!existsSync(keyFile)) {
    console.error(`No signing key at ${keyFile}.`);
    process.exit(1);
  }
  const key = createPrivateKey(readFileSync(keyFile));
  const der = createPublicKey(key).export({ type: "spki", format: "der" });
  if (der.subarray(der.length - 32).toString("hex") !== PUBLIC_KEY_HEX) {
    console.error("This key is not the release key the app checks.");
    process.exit(1);
  }
  writeFileSync(sigPath, sign(null, message(), key).toString("hex") + "\n");
  console.log("registry.json.sig written");
}
