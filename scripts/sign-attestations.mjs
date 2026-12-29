// Sign each site's agent files with its publisher key and write <site>/attestation.json.
//
// The private keys live in .keys/ (git-ignored, never published). A missing key is created
// on first run, so a fresh clone gets its own publisher identity. A site marked
// keepCurrentAttestation keeps its file while it still states the same files, publisher,
// origins and key: a new ECDSA signature would only make a deployed copy differ. Usage:
//   node scripts/sign-attestations.mjs [--site-dir <dir> --network <name> --origin <origin>]...
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { webcrypto } from "node:crypto";
import { ATTESTED, ROOT, SITES } from "./paths.mjs";
import { canonicalJson, keyFingerprint, publicJwk, signManifestAttestation, verifyManifestAttestation } from "../packages/agentify-dom/agentify-dom.js";

const KEYS = path.join(ROOT, ".keys");
const ECDSA = { name: "ECDSA", namedCurve: "P-256" };

/** Load a publisher's key pair from .keys/, or make and save one. */
export async function publisherKeys(network) {
  const file = path.join(KEYS, `${network}.private.jwk.json`);
  let jwk;
  try {
    jwk = JSON.parse(await readFile(file, "utf8"));
  } catch {
    const pair = await webcrypto.subtle.generateKey(ECDSA, true, ["sign", "verify"]);
    jwk = await webcrypto.subtle.exportKey("jwk", pair.privateKey);
    await mkdir(KEYS, { recursive: true });
    await writeFile(file, `${JSON.stringify(jwk, null, 2)}\n`, { mode: 0o600 });
    console.log(`created publisher key ${path.relative(ROOT, file)}`);
  }
  const privateKey = await webcrypto.subtle.importKey("jwk", jwk, ECDSA, false, ["sign"]);
  const { d, key_ops, ...pub } = jwk;
  const publicKey = await webcrypto.subtle.importKey("jwk", { ...pub, key_ops: ["verify"] }, ECDSA, true, ["verify"]);
  return { privateKey, publicKey };
}

/**
 * Whether an attestation still says what signing now would say: a valid signature over the
 * digests of exactly these files, by this key, for this publisher and these origins.
 */
export async function isCurrent(attestation, { files, publicKey, publisher, origins }) {
  const verdict = await verifyManifestAttestation(attestation, files);
  return verdict.ok
    && canonicalJson(attestation.subjects.map((s) => s.path)) === canonicalJson(Object.keys(files).sort())
    && canonicalJson(attestation.publisher) === canonicalJson(publisher)
    && canonicalJson(attestation.origins) === canonicalJson(origins)
    && attestation.keyFingerprint === (await keyFingerprint(await publicJwk(publicKey)));
}

/**
 * Sign one site folder.
 *
 * :param site: {dir, network, publisher, origins, keepCurrentAttestation}
 * :param options: {previous}: the attestation text a kept site had before its folder was
 *   rebuilt; by default the folder's own attestation.json.
 * :return: The attestation.
 */
export async function signSite(site, { previous = null } = {}) {
  const files = {};
  for (const rel of ATTESTED(site)) files[rel] = await readFile(path.join(site.dir, rel));
  const keys = await publisherKeys(site.network);
  const target = path.join(site.dir, "attestation.json");
  const label = `${path.relative(ROOT, site.dir) || "."}/attestation.json`;
  if (site.keepCurrentAttestation) {
    const text = previous ?? (await readFile(target, "utf8").catch(() => null));
    const old = text ? JSON.parse(text) : null;
    if (old && (await isCurrent(old, { files, publicKey: keys.publicKey, publisher: site.publisher, origins: site.origins }))) {
      await writeFile(target, text);
      console.log(`kept ${label} · its files, origins and key are unchanged`);
      return old;
    }
  }
  const attestation = await signManifestAttestation({ files, ...keys, publisher: site.publisher, origins: site.origins });
  const verdict = await verifyManifestAttestation(attestation, files);
  if (!verdict.ok) throw new Error(`Self-check failed for ${site.network}: ${verdict.reason}`);
  await writeFile(target, `${JSON.stringify(attestation, null, 2)}\n`);
  console.log(`signed ${label} · ${attestation.keyFingerprint} · ${attestation.subjects.length} files`);
  return attestation;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  for (const site of SITES) await signSite(site);
}
