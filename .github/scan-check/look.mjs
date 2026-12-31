// The start page, the progress window and an error at phone sizes and large text. Android's text size multiplies every font size and leaves widths alone.
import { chromium } from 'playwright-core'; import { writeFileSync } from 'node:fs';
const [BASE, W, OUT] = process.argv.slice(2); const rows = [];
const browser = await chromium.launch({ channel: 'chrome' });
const grow = (zoom) => { const st = (window.__z ??= new WeakMap()); for (const el of document.querySelectorAll('body, body *')) { if (st.has(el)) continue; const size = parseFloat(getComputedStyle(el).fontSize); st.set(el, size); } for (const el of document.querySelectorAll('body, body *')) if (!el.dataset.z) { el.dataset.z = 1; el.style.fontSize = st.get(el) * zoom + 'px'; } };
const measure = () => { const cut = []; for (const el of document.querySelectorAll('button, p, h1, h2, h3, span')) { const r = el.getBoundingClientRect(); if (!r.width || !el.textContent.trim() || el.closest('.pointer-events-none')) continue; if (el.closest('.overflow-auto')) continue; if (r.right > innerWidth + 1 || r.left < -1) cut.push(`${el.tagName} "${el.textContent.trim().slice(0, 40)}" ${Math.round(r.left)}..${Math.round(r.right)}`); } return { sideways: document.documentElement.scrollWidth - innerWidth, cut: cut.slice(0, 12) }; };
for (const [w, h, zoom] of [[427, 795, 1.56], [427, 795, 1], [360, 700, 2], [320, 640, 1.56]]) {
  const p = await (await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, isMobile: true, hasTouch: true })).newPage();
  const shot = async (scene, full = false) => { await p.evaluate(grow, zoom); await p.waitForTimeout(200); rows.push(`${w}x${h} text ${zoom} ${scene}: ${JSON.stringify(await p.evaluate(measure))}`); await p.screenshot({ path: `${OUT}/look-${w}-${zoom}-${scene}.jpg`, type: 'jpeg', quality: 65, fullPage: full }); };
  await p.goto(BASE); await p.waitForTimeout(1200); await shot('start', true); { const b = await p.getByRole('button', { name: /take a picture/i }).boundingBox(); rows.push(`  Take a picture: ${Math.round(b.y)} to ${Math.round(b.y + b.height)} of ${h}`); }
  await p.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent.includes('Take a picture')).scrollIntoView({ block: 'start' })); await shot('buttons');
  const input = p.locator('input[type=file]').first();
  await p.route('**/reader/models/**', async (r) => { await new Promise((ok) => setTimeout(ok, 60000)); await r.abort().catch(() => {}); });
  await input.setInputFiles(`${W}/melody.png`); await p.waitForSelector('[role=dialog] h2'); await p.waitForTimeout(5000); await shot('progress');
  await p.locator('[aria-label="Cancel recognition"]').click(); await p.waitForTimeout(1500); await shot('cancelled');
  await p.unroute('**/reader/models/**'); await p.route('**/reader/models/**', (r) => r.abort()); await p.goto(BASE); await p.waitForTimeout(500);
  await input.setInputFiles(`${W}/melody.png`); await p.waitForSelector('[role=alert]', { timeout: 90000 }); await p.waitForTimeout(400); const box = await p.locator('[role=alert]').boundingBox(); rows.push(`  error in view by itself: ${box.y >= 0 && box.y < h}`); await shot('error'); rows.push('  error text: ' + await p.locator('[role=alert]').innerText());
  await p.goto(BASE); await p.getByRole('button', { name: /hear a sample/i }).click(); await p.getByText(/measures? · \d+ notes/).waitFor(); await p.waitForTimeout(2500); await shot('player'); await shot('player-all', true); await p.close();
}
writeFileSync(`${OUT}/look.txt`, rows.join('\n')); console.log(rows.join('\n')); await browser.close(); process.exit(0);
