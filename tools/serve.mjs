// Petit serveur statique pour les tests (types MIME corrects, pas de cache HTTP). Usage : node tools/serve.mjs [port]
import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { join, normalize, extname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const TYPES = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".json": "application/json", ".webmanifest": "application/manifest+json",
  ".png": "image/png", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".txt": "text/plain; charset=utf-8", ".md": "text/plain; charset=utf-8",
};
/** Démarre le serveur ; `prefix` imite le sous-dossier de GitHub Pages (/coach-pro/). */
export function serve({ port = 0, prefix = "/coach-pro/" } = {}) {
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url || "/", "http://x");
      if (!url.pathname.startsWith(prefix)) { res.writeHead(404); res.end("hors du site"); return; }
      let p = decodeURIComponent(url.pathname.slice(prefix.length)) || "index.html";
      if (p.endsWith("/")) p += "index.html";
      const file = normalize(join(ROOT, p));
      if (!file.startsWith(ROOT) || /(^|\/)\.(git|env)/.test(p)) { res.writeHead(403); res.end(); return; }
      const s = await stat(file);
      if (!s.isFile()) throw new Error("pas un fichier");
      res.writeHead(200, { "Content-Type": TYPES[extname(file)] || "application/octet-stream", "Cache-Control": "no-store" });
      res.end(await readFile(file));
    } catch { res.writeHead(404); res.end("introuvable"); }
  });
  // Port déjà pris (ou refusé) : la promesse rejette, au lieu d'une exception non rattrapée qui fait tomber le processus.
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => {
      server.off("error", reject);
      const a = /** @type {any} */ (server.address());
      resolve({ server, url: `http://127.0.0.1:${a.port}${prefix}` });
    });
  });
}
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const { url } = await serve({ port: Number(process.argv[2] || 8765) });
  console.log(`Élan servi sur ${url}`);
}
