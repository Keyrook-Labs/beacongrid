// site/zip-store.js writes real ZIP archives (checked byte by byte, then by unzip -t and
// Python's zipfile), and the playground's "Download .zip" bundle unzips into a site that
// passes the official builder and runs on the library it carries.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";
import { BRIDGE_FILE, LIB_PATH, TEMPLATES, isActionName, scaffoldFiles, zipName } from "../site/playground-core.js";
import { scanDeclarativeActions } from "../site/lib/agentify-dom.js";
import { crc32, zipStore } from "../site/zip-store.js";
import { BUILDER, HAS_REF, REF_RUNTIME } from "../scripts/paths.mjs";
import { ROOT } from "./helpers.mjs";
import { parseHtml } from "./mini-dom.mjs";

const encode = (text) => new TextEncoder().encode(text);
const HAS_UNZIP = spawnSync("unzip", ["-v"]).status === 0;
const HAS_PYTHON = spawnSync("python3", ["-c", "import zipfile"]).status === 0;
/** testzip() reads every entry and checks its CRC-32; it returns the first bad name. */
const PYTHON = `
import json, sys, zipfile
with zipfile.ZipFile(sys.argv[1]) as z:
    print(json.dumps({"bad": z.testzip(), "names": z.namelist(), "files": {n: z.read(n).decode("utf-8") for n in z.namelist()},
                      "methods": sorted({i.compress_type for i in z.infolist()}), "modes": sorted({oct(i.external_attr >> 16) for i in z.infolist()})}))
`;

const FILES = { "index.html": "<!doctype html>\n<title>Café · đá</title>\n", "lib/empty.js": "", "bridge/bridge-actions.js": "export const x = 1;\n".repeat(400), "ghi-chú.txt": "UTF-8 name" };

/** Write bytes into a fresh folder, run `use`, then remove the folder. */
async function withZip(bytes, use) {
  const dir = await mkdtemp(path.join(tmpdir(), "zip-store-"));
  try {
    const file = path.join(dir, "out.zip");
    await writeFile(file, bytes);
    return await use(file, dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** Unzip with Info-ZIP into dir/site and list the files there. */
async function unzip(file, dir) {
  const out = path.join(dir, "site");
  const run = spawnSync("unzip", ["-q", file, "-d", out], { encoding: "utf8" });
  assert.equal(run.status, 0, run.stderr);
  const entries = await readdir(out, { recursive: true, withFileTypes: true });
  return { out, names: entries.filter((e) => e.isFile()).map((e) => path.relative(out, path.join(e.parentPath, e.name))).sort() };
}

test("crc32 matches the IEEE 802.3 check values", () => {
  assert.equal(crc32(encode("123456789")), 0xcbf43926);
  assert.equal(crc32(encode("The quick brown fox jumps over the lazy dog")), 0x414fa339);
  assert.equal(crc32(new Uint8Array(0)), 0);
});

test("every entry has a local header and a central directory record with its CRC-32 and size", () => {
  const zip = zipStore(FILES);
  const view = new DataView(zip.buffer);
  const u16 = (at) => view.getUint16(at, true);
  const u32 = (at) => view.getUint32(at, true);
  const end = zip.length - 22;
  assert.equal(u32(end), 0x06054b50, "end of central directory");
  assert.deepEqual([u16(end + 8), u16(end + 10)], [4, 4]);
  assert.equal(u32(end + 16) + u32(end + 12), end, "the directory ends where the end record starts");
  let at = u32(end + 16);
  for (const [name, content] of Object.entries(FILES)) {
    const data = encode(content);
    assert.equal(u32(at), 0x02014b50, "central record");
    assert.deepEqual([u16(at + 8), u16(at + 10)], [0x0800, 0], "UTF-8 names, stored");
    assert.deepEqual([u32(at + 16), u32(at + 20), u32(at + 24)], [crc32(data), data.length, data.length]);
    const nameLength = u16(at + 28);
    assert.equal(new TextDecoder().decode(zip.subarray(at + 46, at + 46 + nameLength)), name);
    const local = u32(at + 42);
    assert.equal(u32(local), 0x04034b50, "local header");
    assert.deepEqual([u32(local + 14), u32(local + 18), u32(local + 22), u16(local + 26)], [crc32(data), data.length, data.length, nameLength]);
    assert.deepEqual(zip.subarray(local + 30 + nameLength, local + 30 + nameLength + data.length), data);
    at += 46 + nameLength;
  }
  assert.equal(at, end);
});

test("the archive passes unzip -t", { skip: !HAS_UNZIP && "unzip is not installed" }, async () => {
  await withZip(zipStore(FILES), (file) => {
    const run = spawnSync("unzip", ["-t", file], { encoding: "utf8" });
    assert.equal(run.status, 0, run.stdout + run.stderr);
    assert.match(run.stdout, /No errors detected/);
  });
});

test("Python's zipfile reads it back: testzip() is None and every file is unchanged", { skip: !HAS_PYTHON && "python3 is not installed" }, async () => {
  await withZip(zipStore(FILES), (file) => {
    const run = spawnSync("python3", ["-c", PYTHON, file], { encoding: "utf8", env: { ...process.env, PYTHONIOENCODING: "utf-8" } });
    assert.equal(run.status, 0, run.stderr);
    const read = JSON.parse(run.stdout);
    assert.equal(read.bad, null);
    assert.deepEqual(read.names, Object.keys(FILES));
    assert.deepEqual(read.files, FILES);
    assert.deepEqual([read.methods, read.modes], [[0], ["0o100644"]]);
  });
});

test("paths that could leave the unzip folder are refused", () => {
  for (const name of ["/etc/passwd", "../up.txt", "a/../../b", "a//b", "a/", "", ".", "a\\b"]) assert.throws(() => zipStore({ [name]: "x" }), /Unsafe path/, name);
});

test("zipName makes an ASCII slug of the site name", () => {
  assert.equal(zipName("Corner Bakery"), "corner-bakery-oaw-scaffold.zip");
  assert.equal(zipName("  Café Đà Nẵng / Co. "), "cafe-da-nang-co-oaw-scaffold.zip");
  assert.equal(zipName("../../x"), "x-oaw-scaffold.zip");
  assert.equal(zipName("日本"), "site-oaw-scaffold.zip");
});

/** The playground's files for a template, plus the library, as "Download .zip" packs them. */
async function bundle(template) {
  const actions = scanDeclarativeActions(parseHtml(template.html)).filter((a) => isActionName(a.name));
  const { files } = scaffoldFiles({ site: template.site, offers: template.offers, cannot: template.cannot, share: template.share, actions, markup: template.html });
  return { actions, files: { ...files, [LIB_PATH]: await readFile(path.join(ROOT, "site", LIB_PATH)) } };
}

for (const template of TEMPLATES) {
  const count = template.share.length ? 8 : 7;
  test(`${template.label}: the .zip unzips into ${count} files that pass the builder and run`, { skip: !HAS_UNZIP && "unzip is not installed" }, async () => {
    const { actions, files } = await bundle(template);
    await withZip(zipStore(files), async (file, dir) => {
      const { out, names } = await unzip(file, dir);
      assert.equal(names.length, count);
      assert.deepEqual(names, Object.keys(files).sort());
      assert.equal(names.includes(BRIDGE_FILE), template.share.length > 0);
      assert.deepEqual(await readFile(path.join(out, LIB_PATH)), files[LIB_PATH]);
      const html = await readFile(path.join(out, "index.html"), "utf8");
      assert.ok(html.includes(template.html.trim()), "the builder's markup, unchanged");
      assert.doesNotMatch(html.replace(/<!--[\s\S]*?-->/g, ""), /site\.js/, "no script the .zip does not carry");
      assert.match(html, /<link rel="icon" href="data:,">/, "no favicon request that would 404");

      // The unzipped page's own app.js, on its own forms and its own copy of the library.
      await writeFile(path.join(out, "package.json"), '{"type":"module"}');
      const page = parseHtml(html.replace("<!doctype html>", ""));
      const before = globalThis.document;
      globalThis.document = { querySelectorAll: (selector) => page.querySelectorAll(selector).map((el) => Object.assign(el, { addEventListener() {} })) };
      try {
        const { App } = await import(pathToFileURL(path.join(out, "app.js")).href);
        const read = actions.find((a) => a.effect === "read");
        const args = template.id === "freight" ? { lane: "vnsgn-nlrtm", weightKg: 1200 } : {};
        assert.equal((await App.page[read.name](args)).ok, true);
        const change = actions.find((a) => a.effect === "irreversible");
        assert.equal((await App.page[change.name]({})).ok, false, "a change without its inputs is refused");
      } finally {
        globalThis.document = before;
      }

      if (HAS_REF) {
        const hocon = names.find((name) => name.endsWith(".hocon"));
        const run = spawnSync(process.execPath, [BUILDER, path.join(out, hocon), "--manifest", path.join(out, "agent-manifest.json"), "--runtime", REF_RUNTIME], { encoding: "utf8" });
        const output = run.stdout + run.stderr;
        assert.equal(run.status, 0, output);
        assert.doesNotMatch(output, /^(WARNING|ERROR): /m, output);
      }
    });
  });
}
