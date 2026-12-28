// Capture 1280×800 screenshots of BeaconGrid and Fieldcraft Optical with headless Chrome
// (DevTools protocol, --mute-audio), and print any console errors the pages log.
//
// It starts scripts/serve.mjs's servers itself, unless they already run, and stops them at
// the end. Usage:
//   node scripts/screenshot.mjs [--out docs_dev] [--chrome <path>] [--shot name=url]...
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { ROOT } from "./paths.mjs";
import { startServers } from "./serve.mjs";

const CHROME = process.env.CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const argValue = (name, fallback) => {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : fallback;
};
const OUT = path.resolve(ROOT, argValue("--out", "docs_dev"));

const DEFAULT_SHOTS = [
  ["screenshot-beacongrid.png", "http://127.0.0.1:8082/?tab=directory&select=fieldcraft-optical&probe=fieldcraft"],
  ["screenshot-fieldcraft.png", "http://localhost:8083/"],
];

function shotsFromArgs() {
  const shots = [];
  process.argv.forEach((arg, i) => {
    if (arg === "--shot") {
      const [name, ...url] = process.argv[i + 1].split("=");
      shots.push([name, url.join("=")]);
    }
  });
  return shots.length ? shots : DEFAULT_SHOTS;
}

/** A minimal DevTools protocol client over the browser's WebSocket. */
class Cdp {
  constructor(url) {
    this.ws = new WebSocket(url);
    this.id = 0;
    this.pending = new Map();
    this.handlers = [];
    this.ws.onmessage = ({ data }) => {
      const message = JSON.parse(data);
      if (message.id && this.pending.has(message.id)) {
        const { resolve, reject } = this.pending.get(message.id);
        this.pending.delete(message.id);
        message.error ? reject(new Error(message.error.message)) : resolve(message.result);
      } else for (const handler of this.handlers) handler(message);
    };
  }

  open() { return new Promise((resolve, reject) => { this.ws.onopen = resolve; this.ws.onerror = reject; }); }

  send(method, params = {}, sessionId) {
    const id = ++this.id;
    this.ws.send(JSON.stringify({ id, method, params, sessionId }));
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function launchChrome(profile) {
  const chrome = spawn(CHROME, [
    "--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--mute-audio", "--hide-scrollbars",
    "--no-first-run", "--no-default-browser-check", "--disable-extensions", "--window-size=1280,800", "about:blank",
  ], { stdio: ["ignore", "ignore", "pipe"] });
  let stderr = "";
  chrome.stderr.on("data", (chunk) => { stderr += chunk; });
  for (let i = 0; i < 100; i++) {
    const match = stderr.match(/DevTools listening on (ws:\/\/\S+)/);
    if (match) return { chrome, ws: match[1] };
    await sleep(100);
  }
  chrome.kill();
  throw new Error(`Chrome did not start: ${stderr.slice(0, 400)}`);
}

export async function capture(shots = DEFAULT_SHOTS, { out = OUT, settleMs = 4500, actions = {} } = {}) {
  let servers = null;
  try {
    servers = await startServers({ quiet: true });
  } catch (error) {
    if (error.code !== "EADDRINUSE") throw error;
    console.log("Servers already running on 8082/8083; using them.");
  }
  const profile = await mkdtemp(path.join(tmpdir(), "beacongrid-chrome-"));
  const { chrome, ws } = await launchChrome(profile);
  const cdp = new Cdp(ws);
  await cdp.open();
  const problems = [];
  try {
    for (const [name, url] of shots) {
      const { targetId } = await cdp.send("Target.createTarget", { url: "about:blank" });
      const { sessionId } = await cdp.send("Target.attachToTarget", { targetId, flatten: true });
      const logs = [];
      cdp.handlers = [(message) => {
        if (message.sessionId !== sessionId) return;
        if (message.method === "Runtime.exceptionThrown") logs.push(`exception: ${message.params.exceptionDetails.exception?.description || message.params.exceptionDetails.text}`);
        if (message.method === "Runtime.consoleAPICalled" && ["error", "warning"].includes(message.params.type)) logs.push(`${message.params.type}: ${message.params.args.map((a) => a.value ?? a.description ?? "").join(" ")}`);
        if (message.method === "Log.entryAdded" && message.params.entry.level === "error") logs.push(`log: ${message.params.entry.text} ${message.params.entry.url || ""}`);
      }];
      await cdp.send("Runtime.enable", {}, sessionId);
      await cdp.send("Log.enable", {}, sessionId);
      await cdp.send("Page.enable", {}, sessionId);
      await cdp.send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false }, sessionId);
      await cdp.send("Page.navigate", { url }, sessionId);
      await sleep(settleMs);
      if (actions[name]) {
        await cdp.send("Runtime.evaluate", { expression: actions[name], awaitPromise: true, replMode: true }, sessionId);
        await sleep(1200);
      }
      const metrics = await cdp.send("Runtime.evaluate", { expression: "JSON.stringify({w: document.documentElement.scrollWidth, h: document.documentElement.scrollHeight, overflowX: document.documentElement.scrollWidth > innerWidth})", returnByValue: true }, sessionId);
      const shot = await cdp.send("Page.captureScreenshot", { format: "png", clip: { x: 0, y: 0, width: 1280, height: 800, scale: 1 } }, sessionId);
      await writeFile(path.join(out, name), Buffer.from(shot.data, "base64"));
      console.log(`${name}  ${url}  ${metrics.result.value}`);
      for (const line of logs) console.log(`  ${line}`);
      problems.push(...logs.map((l) => `${name}: ${l}`));
      await cdp.send("Target.closeTarget", { targetId });
    }
  } finally {
    cdp.ws.close();
    chrome.kill();
    await sleep(300);
    await rm(profile, { recursive: true, force: true });
    if (servers) await servers.close();
  }
  return problems;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const actionsArg = argValue("--eval", null);
  const shots = shotsFromArgs();
  const actions = actionsArg ? Object.fromEntries(shots.map(([name]) => [name, actionsArg])) : {};
  await capture(shots, { actions });
}
