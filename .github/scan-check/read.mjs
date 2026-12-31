// Opens the built site the way a visitor does, hands it each page, and keeps what it read.
import { chromium, webkit, firefox } from 'playwright-core'; import { execSync } from 'node:child_process'; import http from 'node:http'; import { readFileSync, writeFileSync, existsSync, statSync, createReadStream } from 'node:fs'; import { join, extname, basename } from 'node:path';
const [DIST, W, OUT] = process.argv.slice(2);
import { serve as start } from './serve.mjs'; const serve = async (isolated) => (await start(DIST, { isolated })).base;
const LABEL = process.argv[5], jobs = process.argv.slice(6).map((f) => [f]);
const ENGINE = { webkit, firefox }[LABEL]; const browser = ENGINE ? await ENGINE.launch() : await chromium.launch({ channel: 'chrome', args: LABEL === 'gpu' ? ['--enable-unsafe-webgpu', '--use-angle=vulkan', '--enable-features=Vulkan', '--disable-vulkan-surface', '--ignore-gpu-blocklist'] : [] }); const rows = [];
const run = async (label, base, list, opts = {}) => {
  const c = await browser.newContext({ viewport: { width: 427, height: 795 }, deviceScaleFactor: 2, ...(LABEL === 'firefox' ? {} : { isMobile: true, hasTouch: true }) });
  const p = await c.newPage(); let bytes = 0; const logs = [];
  p.on('console', (m) => logs.push(`${m.type()} ${m.text()}`.slice(0, 700))); p.on('pageerror', (e) => logs.push('PAGEERROR ' + e.message)); p.on('requestfailed', (r) => logs.push('FAILED ' + r.url()));
  c.on('response', (r) => { if (/reader\/models/.test(r.url())) bytes += Number(r.headers()['content-length'] ?? 0); });
  for (const [file, as] of list) {
    const name = `${label}-${as ?? basename(file).replace('.', '-')}`; await p.goto(base); await p.waitForTimeout(1500);
    const v = p; if (label === 'gpu') console.log('gpu', await p.evaluate(async () => { const a = await navigator.gpu?.requestAdapter(); return a ? JSON.stringify([a.info.vendor, a.info.architecture, a.info.description, a.features.has('shader-f16')]) : 'no adapter'; }));
    const t = Date.now(); await v.locator('input[type=file]').first().setInputFiles(join(W, file));
    let seen = new Set(), done = '', peak = 0; const mem = setInterval(() => { try { const m = Math.max(...execSync('ps -eo rss,args', { encoding: 'utf8' }).split('\n').filter((l) => /type=renderer|WPEWebProcess|WebKitWebProcess|-contentproc/.test(l)).map((l) => +l.trim().split(/\s+/)[0] || 0)); peak = Math.max(peak, m); } catch {} }, 1000);
    while (Date.now() - t < +(process.env.LIMIT ?? 300) * 1000) { const s = await v.evaluate(() => ({ toast: document.querySelector('[data-sonner-toast]')?.textContent ?? '', alert: document.querySelector('[role=alert]')?.textContent ?? '', text: document.body.innerText.match(/\d+ measures? · \d+ notes/)?.[0] ?? '', dialog: document.querySelector('[role=dialog] [aria-live]')?.textContent ?? '' })); if (s.dialog) seen.add(s.dialog.replace(/\d+ of (\d+)/, 'N of $1')); if (s.text || s.alert) { done = s.alert ? 'ALERT ' + s.alert : s.text; break; } await p.waitForTimeout(250); }
    clearInterval(mem); const seconds = Math.round((Date.now() - t) / 1000); const xml = await v.evaluate(async () => { let best; for (const d of await indexedDB.databases()) { const db = await new Promise((r) => { const q = indexedDB.open(d.name); q.onsuccess = () => r(q.result); }); for (const s of db.objectStoreNames) { const all = await new Promise((r) => { const q = db.transaction(s).objectStore(s).getAll(); q.onsuccess = () => r(q.result); }); for (const x of all) if (x.xml && x.source === 'scan' && (!best || x.createdAt > best.createdAt)) best = x; } db.close(); } return best?.xml; });
    if (xml && !done.startsWith('ALERT') && done) writeFileSync(`${OUT}/read/${name}.musicxml`, xml);
    await p.waitForTimeout(1500); await p.screenshot({ path: `${OUT}/read/${name}.jpg`, type: 'jpeg', quality: 70, fullPage: true });
    let play = ''; if (!done.startsWith('ALERT') && done) { await v.getByRole('button', { name: /^play$/i }).first().click({ timeout: 3000 }).catch(() => {}); await p.waitForTimeout(2500); play = await v.evaluate(() => [...document.querySelectorAll('button')].map((b) => b.textContent.trim() || b.ariaLabel).filter((t) => /play|pause/i.test(t)).join('|') + ' ' + (document.body.innerText.match(/0:0\d/g) ?? []).join(',')); }
    rows.push({ name, seconds, done, play, peakMB: Math.round(peak / 1024), downloadedMB: Math.round(bytes / 1e6), steps: [...seen] }); console.log(JSON.stringify(rows.at(-1)));
  }
  writeFileSync(`${OUT}/console-${label}-${list[0][0]}.txt`, logs.join('\n')); await c.close();
};
if (LABEL === 'cuts') { await browser.close(); process.argv = [process.argv[0], '', DIST, W, OUT]; await import('./cuts.mjs'); }
else if (LABEL === 'site') { process.argv = [process.argv[0], '', await serve(false), W, OUT, DIST]; await browser.close(); await import('./site.mjs'); }
else if (LABEL === 'title') { process.argv = [process.argv[0], '', await serve(false), W, OUT]; await browser.close(); await import('./title.mjs'); }
else if (LABEL === 'sound') { process.argv = [process.argv[0], '', await serve(false), W, OUT]; await browser.close(); await import('./sound.mjs'); }
else if (LABEL.startsWith('colors')) { process.argv = [process.argv[0], '', await serve(false), W, OUT, DIST, LABEL.slice(7) || 'all']; await browser.close(); await import('./colors.mjs'); }
else if (LABEL === 'look') { process.argv = [process.argv[0], '', await serve(false), W, OUT]; await browser.close(); await import('./look.mjs'); }
else { await run(LABEL, await serve(LABEL === 'four'), jobs); writeFileSync(`${OUT}/rows-${LABEL}-${jobs[0][0]}.json`, JSON.stringify(rows, null, 1)); await browser.close(); process.exit(0); }
