// Minimal static server for the web app (no dependencies).
// Usage: node scripts/serve.mjs [port] [--lan]   (--lan also listens on the local network)
import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { findPuzzles } from './puzzles.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'web');
// the book's puzzles: in web/puzzles or in the puzzle repo next to this one (see puzzles.mjs)
const puzzles = findPuzzles();
const port = Number(process.argv.find((a) => /^\d+$/.test(a)) || 8765);
const host = process.argv.includes('--lan') ? '0.0.0.0' : '127.0.0.1';
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.ico': 'image/x-icon',
};

// the same response headers as the hosted site (web/_headers, Cloudflare Pages format), so the security policy
// is also tried out locally
async function headersFor(rel) {
  let text = '';
  try { text = await readFile(path.join(root, '_headers'), 'utf8'); } catch { return {}; }
  const out = {};
  let match = false;
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    if (!/^\s/.test(line)) {
      const pat = line.trim();
      match = pat === rel || (pat.endsWith('*') && rel.startsWith(pat.slice(0, -1)));
    } else if (match) {
      const i = line.indexOf(':');
      if (i > 0) out[line.slice(0, i).trim()] = line.slice(i + 1).trim();
    }
  }
  return out;
}

http.createServer(async (req, res) => {
  try {
    let rel = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    const extra = await headersFor(rel);
    if (rel.endsWith('/')) rel += 'index.html';
    const [base, sub] = puzzles && rel.startsWith('/puzzles/') ? [puzzles, rel.slice('/puzzles'.length)] : [root, rel];
    const file = path.normalize(path.join(base, sub));
    if (!file.startsWith(base)) { res.writeHead(403).end(); return; }
    if (!(await stat(file)).isFile()) throw new Error('not a file');
    const body = await readFile(file);
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Content-Length': body.length, ...extra, 'Cache-Control': 'no-cache' });
    res.end(body);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain' }).end('Not found');
  }
}).listen(port, host, () => {
  console.log(`Murdoku Scanner: http://localhost:${port}`);
  console.log(puzzles ? `Puzzels: ${puzzles}` : 'Puzzels: geen gevonden, alleen de voorbeeldpuzzel (zie scripts/puzzles.mjs)');
});
