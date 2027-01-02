// Build the static GitHub Pages bundle in docs/:
//   docs/index.html                        BeaconGrid
//   docs/demo-shop/index.html              Fieldcraft Optical
//   docs/packages/agentify-dom/            the library and its README
//   docs/lib/beacongrid-passport.js        the live preview and embed module copied from site/lib/
//   docs/.nojekyll                         so .well-known/ is published
//
// With neither variable set, it builds the published copy (paths.mjs HOSTED): BeaconGrid's
// partner tool, link label and allowed_peers point at the hosted Fieldcraft Optical, both
// networks are rebuilt there with the official builder, and both attestations are signed
// for the hosted origins. docs/ never ships a localhost partner by accident.
//
// Elsewhere, set PAGES_URL to the hosted address of your docs/, such as
// https://you.github.io/beacongrid/, and PARTNER_URL to Fieldcraft Optical's own folder when
// it is not served from docs/demo-shop/. The build writes PARTNER_URL to
// docs/partner-config.js, which the directory and the bridge both read. PAGES_URL= (empty)
// builds a local preview that keeps the localhost partner.
//
// Usage: npm run build
//        npm run build -- --beacongrid-only  (keep the existing demo-shop trees)
//        PAGES_URL=https://you.github.io/beacongrid/ [PARTNER_URL=https://...] npm run build
import { spawnSync } from "node:child_process";
import { cp, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { HOSTED, ROOT, SITES, partnerConfigModule } from "./paths.mjs";
import { runBuilder } from "./build-networks.mjs";
import { signSite } from "./sign-attestations.mjs";

const DOCS = path.join(ROOT, "docs");
const beaconGridOnly = process.argv.includes("--beacongrid-only");
const LOCAL_PARTNER = "http://localhost:8083/fieldcraft";
const custom = process.env.PAGES_URL !== undefined || process.env.PARTNER_URL !== undefined;
const pagesSetting = custom ? process.env.PAGES_URL : HOSTED.pages;
const partnerSetting = custom ? process.env.PARTNER_URL : HOSTED.partner;
const pagesUrl = pagesSetting ? new URL(pagesSetting.replace(/\/?$/, "/")) : null;
const partnerBaseUrl = partnerSetting ? new URL(partnerSetting.replace(/\/?$/, "/")) : null;

if (pagesUrl && pagesUrl.protocol !== "https:") {
  console.error("PAGES_URL must be an https URL.");
  process.exit(1);
}
if (partnerBaseUrl && partnerBaseUrl.protocol !== "https:") {
  console.error("PARTNER_URL must be an https URL.");
  process.exit(1);
}

// Make sure the sources are built and current first.
const built = spawnSync(process.execPath, [path.join(ROOT, "scripts", "build-networks.mjs"), ...(beaconGridOnly ? ["--beacongrid-only"] : [])], { stdio: "inherit" });
if (built.status !== 0) process.exit(1);

// The hosted Fieldcraft's attestation, kept when nothing it signs has changed.
const docsPartner = path.join(DOCS, "demo-shop");
let previousAttestation = null;
if (beaconGridOnly) {
  await mkdir(DOCS, { recursive: true });
  for (const name of await readdir(DOCS)) {
    if (name !== "demo-shop") await rm(path.join(DOCS, name), { recursive: true, force: true });
  }
} else {
  previousAttestation = await readFile(path.join(docsPartner, "attestation.json"), "utf8").catch(() => null);
  await rm(DOCS, { recursive: true, force: true });
  await mkdir(DOCS, { recursive: true });
}

await cp(path.join(ROOT, "site"), DOCS, { recursive: true });
await mkdir(path.join(DOCS, "packages", "agentify-dom"), { recursive: true });
for (const file of ["agentify-dom.js", "README.md"]) await cp(path.join(ROOT, "packages", "agentify-dom", file), path.join(DOCS, "packages", "agentify-dom", file));
await mkdir(path.join(DOCS, "packages", "beacongrid-passport"), { recursive: true });
for (const file of ["beacongrid-passport.js", "README.md"]) await cp(path.join(ROOT, "packages", "beacongrid-passport", file), path.join(DOCS, "packages", "beacongrid-passport", file));
await writeFile(path.join(DOCS, ".nojekyll"), "");
if (!beaconGridOnly) {
  await cp(path.join(ROOT, "demo-shop"), docsPartner, { recursive: true });
  await writeFile(path.join(docsPartner, "_headers"), [
    "/*",
    "  Access-Control-Allow-Origin: *",
    "  Access-Control-Allow-Methods: GET, HEAD, OPTIONS",
    "  Access-Control-Allow-Headers: Content-Type",
    "",
    "/runtime/sandbox-worker.js",
    "  Content-Security-Policy: default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none'",
    "",
    "/bridge/action-bridge.html",
    "  Content-Security-Policy: frame-ancestors *",
    "",
  ].join("\n"));
}

const partnerTarget = partnerBaseUrl
  ? new URL("fieldcraft", partnerBaseUrl)
  : (pagesUrl ? new URL("demo-shop/fieldcraft", pagesUrl) : null);

const docsSites = [
  { ...SITES[0], dir: DOCS, origins: pagesUrl ? [pagesUrl.origin] : SITES[0].origins },
];
if (!beaconGridOnly) {
  docsSites.push({
    ...SITES[1],
    dir: docsPartner,
    origins: partnerBaseUrl
      ? [...new Set([partnerBaseUrl.origin, ...(pagesUrl ? [pagesUrl.origin] : [])])]
      : (pagesUrl ? [pagesUrl.origin] : SITES[1].origins),
  });
}

// README badges and ?probe= permalinks point at the hosted BeaconGrid, wherever docs/ is served.
if (pagesUrl) {
  const htmlPath = path.join(DOCS, "index.html");
  const html = await readFile(htmlPath, "utf8");
  await writeFile(htmlPath, html.replace("</head>", `    <meta name="beacongrid-public-url" content="${pagesUrl.href}">\n  </head>`));
}

if (partnerTarget) {
  const partner = partnerTarget.href;
  const hoconPath = path.join(DOCS, SITES[0].hocon);
  let hocon = (await readFile(hoconPath, "utf8")).replaceAll(LOCAL_PARTNER, partner);
  const manifestPath = path.join(DOCS, "agent-manifest.json");
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  const localOrigin = new URL(LOCAL_PARTNER).origin;
  manifest.allowed_peers = [...new Set(manifest.allowed_peers.map((origin) => origin === localOrigin ? partnerTarget.origin : origin))];
  await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  await writeFile(hoconPath, hocon);
  if (partnerBaseUrl) await writeFile(path.join(DOCS, "partner-config.js"), partnerConfigModule(partnerBaseUrl.href));
  // The partner tool's name comes from the URL's path; ask the builder, then use it in the
  // "How to work" line so the instructions say when to call it.
  const first = runBuilder(docsSites[0]);
  const toolName = [...first.output.matchAll(/^Partner tools: (\S+) -> (\S+) /gm)]
    .find(([, , ref]) => ref === partner)?.[1];
  if (toolName && toolName !== "fieldcraft") {
    hocon = hocon.replace("ask fieldcraft for the price", `ask ${toolName} for the price`);
    await writeFile(hoconPath, hocon);
  }
}

let failed = false;
for (const site of docsSites) {
  const result = runBuilder(site);
  if (!result.ok || result.warnings.length) {
    console.error(result.output);
    failed = true;
  }
}
if (failed) process.exit(1);
for (const site of docsSites) await signSite(site, { previous: site.keepCurrentAttestation ? previousAttestation : null });

console.log(`\nWrote ${path.relative(ROOT, DOCS)}/: BeaconGrid at index.html, agentify-dom at packages/agentify-dom/, and the passport embed at lib/beacongrid-passport.js.`);
console.log(beaconGridOnly ? "Kept both demo-shop trees." : "Built Fieldcraft Optical at docs/demo-shop/.");
if (partnerTarget) console.log(`Partner tool points at ${partnerTarget.href}.`);
if (pagesUrl) console.log(`README badges and ?probe= permalinks use ${pagesUrl.href}.`);
if (!partnerTarget) console.log(`Note: this is a local preview. BeaconGrid's partner tool still points at ${LOCAL_PARTNER}, which works only on this machine. Run npm run build with no PAGES_URL to build the published copy.`);
