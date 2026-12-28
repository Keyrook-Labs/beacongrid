// Serve BeaconGrid on http://127.0.0.1:8082 and Fieldcraft Optical on http://localhost:8083.
//
// Two ports and two host names, as "Two linked sites" in the agentify-website skill's
// linking.md asks: on one host name the runtime's key cookie would reach the other site.
// Both servers bind to 127.0.0.1 only.
//
// Headers: every file gets Access-Control-Allow-Origin: *, as GitHub Pages sends, so other
// sites can read the agent files and BeaconGrid can verify attestation digests.
// runtime/sandbox-worker.js gets the worker Content-Security-Policy. Nothing is cached and
// nothing blocks framing, so other sites can load bridge/action-bridge.html.
//
// BeaconGrid's page expects Fieldcraft on port 8083. On any other pair of ports the server
// adds a beacongrid-partner-url meta tag to BeaconGrid's index.html, so the page finds it.
//
// Usage: node scripts/serve.mjs [--beacongrid-port 8082] [--fieldcraft-port 8083]
import { readFile, realpath, stat } from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import { ROOT } from "./paths.mjs";

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
  ".hocon": "text/plain; charset=utf-8",
};
const WORKER_CSP = "default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none'";

/**
 * Create a static server for one folder.
 *
 * :param folder: The site folder.
 * :param options: {partnerUrl}, named in a meta tag in the folder's index.html.
 * :return: The http.Server (not listening yet).
 */
export function siteServer(folder, { partnerUrl = null } = {}) {
  return http.createServer(async (request, response) => {
    const headers = { "Access-Control-Allow-Origin": "*", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
    if (request.method === "OPTIONS") {
      response.writeHead(204, { ...headers, "Access-Control-Allow-Methods": "GET, HEAD", "Access-Control-Allow-Headers": "*" });
      response.end();
      return;
    }
    if (request.method !== "GET" && request.method !== "HEAD") {
      response.writeHead(405, { ...headers, Allow: "GET, HEAD" });
      response.end();
      return;
    }
    try {
      let pathname = decodeURIComponent(new URL(request.url, "http://x").pathname);
      if (pathname.endsWith("/")) pathname += "index.html";
      const root = await realpath(folder);
      let file = path.resolve(root, `.${pathname}`);
      if ((await stat(file)).isDirectory()) file = path.join(file, "index.html");
      const real = await realpath(file);
      if (real !== root && !real.startsWith(`${root}${path.sep}`)) throw Object.assign(new Error("outside"), { code: "ENOENT" });
      let body = await readFile(real);
      if (partnerUrl && real === path.join(root, "index.html")) body = Buffer.from(body.toString("utf8").replace("</head>", `  <meta name="beacongrid-partner-url" content="${partnerUrl}">\n  </head>`));
      const type = TYPES[path.extname(real).toLowerCase()] || "application/octet-stream";
      if (real.endsWith(`${path.sep}runtime${path.sep}sandbox-worker.js`)) headers["Content-Security-Policy"] = WORKER_CSP;
      response.writeHead(200, { ...headers, "Content-Type": type, "Content-Length": body.length });
      response.end(request.method === "HEAD" ? undefined : body);
    } catch {
      response.writeHead(404, { ...headers, "Content-Type": "text/plain; charset=utf-8" });
      response.end("Not found");
    }
  });
}

/**
 * Start both servers.
 *
 * :param options: {beacongridPort, fieldcraftPort, quiet}
 * :return: {beacongrid, fieldcraft, close()} with the URLs to open.
 */
export async function startServers({ beacongridPort = 8082, fieldcraftPort = 8083, quiet = false } = {}) {
  const partnerUrl = beacongridPort === 8082 && fieldcraftPort === 8083 ? null : `http://localhost:${fieldcraftPort}/`;
  const servers = [
    [siteServer(path.join(ROOT, "site"), { partnerUrl }), beacongridPort],
    [siteServer(path.join(ROOT, "demo-shop")), fieldcraftPort],
  ];
  await Promise.all(servers.map(([server, port]) => new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", resolve);
  })));
  const urls = { beacongrid: `http://127.0.0.1:${beacongridPort}/`, fieldcraft: `http://localhost:${fieldcraftPort}/` };
  if (!quiet) {
    console.log(`BeaconGrid          ${urls.beacongrid}`);
    console.log(`Fieldcraft Optical  ${urls.fieldcraft}`);
    console.log("Bound to 127.0.0.1 only. Press Ctrl+C to stop.");
  }
  return { ...urls, close: () => Promise.all(servers.map(([server]) => new Promise((resolve) => { server.closeAllConnections?.(); server.close(resolve); }))) };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const arg = (name, fallback) => {
    const i = process.argv.indexOf(name);
    return i > 0 ? Number(process.argv[i + 1]) : fallback;
  };
  const running = await startServers({ beacongridPort: arg("--beacongrid-port", 8082), fieldcraftPort: arg("--fieldcraft-port", 8083) });
  const stop = async () => { await running.close(); process.exit(0); };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
}
