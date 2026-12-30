// Build packages/agentify-dom/agentify-dom.js (minified ES module) from src/, then vendor
// the same bytes into site/lib/ and demo-shop/lib/. Usage: node scripts/build-lib.mjs [--check]
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { build } from "esbuild";
import { LIB_DIST, LIB_SRC, ROOT } from "./paths.mjs";

const VENDORED = [path.join(ROOT, "site", "lib", "agentify-dom.js"), path.join(ROOT, "demo-shop", "lib", "agentify-dom.js")];
const PASSPORT = "beacongrid-passport.js";
const LIMIT = 15000;

export async function buildLib() {
  const result = await build({
    entryPoints: [LIB_SRC],
    bundle: false,
    minify: true,
    format: "esm",
    target: "es2022",
    write: false,
    legalComments: "none",
    banner: { js: "// agentify-dom 0.3.0 | MIT | src/agentify-dom.js" },
  });
  return result.outputFiles[0].text;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const check = process.argv.includes("--check");
  const vendored = process.argv.includes("--beacongrid-only") ? [VENDORED[0]] : VENDORED;
  const text = await buildLib();
  const size = Buffer.byteLength(text);
  if (size >= LIMIT) {
    console.error(`agentify-dom.js is ${size} bytes, over the ${LIMIT}-byte budget.`);
    process.exit(1);
  }
  const passport = await readFile(path.join(ROOT, "packages", "beacongrid-passport", PASSPORT), "utf8");
  const outputs = [[LIB_DIST, text], ...vendored.map((file) => [file, text]), [path.join(ROOT, "site", "lib", PASSPORT), passport]];
  let stale = false;
  for (const [file, output] of outputs) {
    const current = await readFile(file, "utf8").catch(() => null);
    if (current === output) continue;
    if (check) { console.error(`${path.relative(ROOT, file)} is out of date. Run npm run build:lib.`); stale = true; continue; }
    await writeFile(file, output);
    console.log(`wrote ${path.relative(ROOT, file)}`);
  }
  if (stale) process.exit(1);
  console.log(`agentify-dom.js: ${size} bytes (budget ${LIMIT}).`);
}
