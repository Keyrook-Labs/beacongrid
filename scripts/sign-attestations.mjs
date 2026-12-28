// Sign each site's agent files with its publisher key and write <site>/attestation.json.
//
// The private keys live in .keys/ (git-ignored, never published). A missing key is created
// on first run, so a fresh clone gets its own publisher identity. Usage:
//   node scripts/sign-attestations.mjs [--site-dir <dir> --network <name> --origin <origin>]...
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { webcrypto } from "node:crypto";
import { ATTESTED, ROOT, SITES } from "./paths.mjs";
import { signManifestAttestation, verifyManifestAttestation } from "../packages/agentify-dom/agentify-dom.js";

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
 * Sign one site folder.
 *
 * :param site: {dir, network, publisher, origins}
 * :return: The attestation.
 */
export async function signSite(site) {
  const files = {};
  for (const rel of ATTESTED(site)) files[rel] = await readFile(path.join(site.dir, rel));
  const keys = await publisherKeys(site.network);
  const attestation = await signManifestAttestation({ files, ...keys, publisher: site.publisher, origins: site.origins });
  const verdict = await verifyManifestAttestation(attestation, files);
  if (!verdict.ok) throw new Error(`Self-check failed for ${site.network}: ${verdict.reason}`);
  await writeFile(path.join(site.dir, "attestation.json"), `${JSON.stringify(attestation, null, 2)}\n`);
  console.log(`signed ${path.relative(ROOT, site.dir) || "."}/attestation.json · ${attestation.keyFingerprint} · ${attestation.subjects.length} files`);
  return attestation;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  for (const site of SITES) await signSite(site);
}
