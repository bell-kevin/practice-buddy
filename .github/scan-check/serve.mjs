// The built site as GitHub Pages serves it (Range included), with switches for a bad connection.
import http from 'node:http'; import { existsSync, statSync, createReadStream, readFileSync } from 'node:fs'; import { join, extname } from 'node:path';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.pdf': 'application/pdf', '.musicxml': 'application/xml', '.txt': 'text/plain; charset=utf-8' };
export const serve = (dist, { pages, isolated, port = 0, inject = '', onPost } = {}) => new Promise((ok) => {
  const net = { cut: false, slow: 0, modelBytes: 0, base: '' };
  const s = http.createServer((q, r) => {
    const u = decodeURIComponent(q.url.split('?')[0]);
    if (q.method === 'POST') { let b = ''; q.on('data', (c) => (b += c)); q.on('end', () => { onPost?.(u, b); r.end(); }); return; }
    if (net.cut) return q.socket.destroy();
    let f = u.startsWith('/practiceBuddy/') ? join(dist, u.slice(15)) : u.startsWith('/pages/') && pages ? join(pages, u.slice(7)) : ''; if (f && u.endsWith('/')) f = join(f, 'index.html');
    if (!f || !existsSync(f) || statSync(f).isDirectory()) { r.statusCode = 404; return r.end('no ' + q.url); }
    r.setHeader('content-type', TYPES[extname(f)] ?? 'application/octet-stream'); if (isolated) { r.setHeader('Cross-Origin-Opener-Policy', 'same-origin'); r.setHeader('Cross-Origin-Embedder-Policy', 'require-corp'); }
    if (inject && f === join(dist, 'index.html')) { const h = readFileSync(f, 'utf8').replace('</head>', `<script>${inject}</script></head>`); r.setHeader('content-length', Buffer.byteLength(h)); return r.end(h); }
    const size = statSync(f).size, m = /^bytes=(\d+)-(\d+)$/.exec(q.headers.range ?? ''); let from = 0, to = size - 1;
    if (m) { from = +m[1]; to = Math.min(+m[2], to); r.statusCode = 206; r.setHeader('content-range', `bytes ${from}-${to}/${size}`); } r.setHeader('content-length', to - from + 1); r.setHeader('accept-ranges', 'bytes');
    const file = createReadStream(f, { start: from, end: to, highWaterMark: 65536 }); const model = /reader\/models\//.test(u);
    file.on('data', (c) => { if (model) net.modelBytes += c.length; if (net.cut) { file.destroy(); return q.socket.destroy(); } if (net.slow && model) { file.pause(); setTimeout(() => file.resume(), net.slow); } }); file.pipe(r);
  }).listen(port, () => { net.base = `http://127.0.0.1:${s.address().port}/practiceBuddy/`; ok(net); });
});
