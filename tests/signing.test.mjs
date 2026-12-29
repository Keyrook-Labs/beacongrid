// A rebuild must not churn the deployed Fieldcraft's attestation: it is kept while it states
// the same files, publisher, origins and key (scripts/sign-attestations.mjs). Fresh keys
// only; nothing here reads .keys/.
import assert from "node:assert/strict";
import test from "node:test";
import { generateSigningKeys, signManifestAttestation } from "../packages/agentify-dom/agentify-dom.js";
import { SITES } from "../scripts/paths.mjs";
import { isCurrent } from "../scripts/sign-attestations.mjs";

test("an attestation is current only for the same files, publisher, origins and key", async () => {
  const files = { "agent-manifest.json": "{}", "site-actions.js": "export const a = 1;" };
  const publisher = { name: "Fieldcraft Optical", contact: "bench@fieldcraft-optical.example" };
  const origins = ["https://fieldcraft-optical.pages.dev"];
  const keys = await generateSigningKeys(true);
  const attestation = await signManifestAttestation({ files, ...keys, publisher, origins });
  const current = (change = {}) => isCurrent(attestation, { files, publicKey: keys.publicKey, publisher, origins, ...change });

  assert.equal(await current(), true);
  assert.equal(await current({ publisher: { contact: publisher.contact, name: publisher.name } }), true, "key order is not a change");
  assert.equal(await current({ files: { ...files, "site-actions.js": "export const a = 2;" } }), false, "a signed file changed");
  assert.equal(await current({ files: { ...files, "links.json": "{}" } }), false, "a file joined the signed set");
  assert.equal(await current({ origins: ["http://localhost:8083"] }), false);
  assert.equal(await current({ publisher: { ...publisher, name: "Someone else" } }), false);
  assert.equal(await current({ publicKey: (await generateSigningKeys(true)).publicKey }), false, "a new key signs afresh");
});

test("only the separately deployed Fieldcraft keeps its attestation; BeaconGrid signs every build", () => {
  assert.deepEqual(SITES.map((site) => [site.network, site.keepCurrentAttestation === true]), [["beacongrid", false], ["fieldcraft", true]]);
});
