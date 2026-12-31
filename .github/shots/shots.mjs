// Phone pictures of the live site for its GitHub page: a public-domain hymn tune, read from a picture, light and dark.
import { chromium } from 'playwright-core'; import { mkdirSync } from 'node:fs'; mkdirSync('out', { recursive: true });
const URL = 'https://bell-kevin.github.io/practice-buddy/'; const browser = await chromium.launch({ channel: 'chrome' }); const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
const c = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, colorScheme: 'light', timezoneId: 'America/Denver', userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36' });
const p = await c.newPage(); p.on('pageerror', (e) => console.log('PAGE ERROR', e.message)); const shot = (n) => p.screenshot({ path: `out/${n}.png` });
await p.goto(URL); await wait(1500); console.log('fonts', await p.evaluate(() => [document.fonts.check('16px Roboto'), getComputedStyle(document.querySelector('h1')).fontFamily])); await shot('start');
await p.locator('input[type=file]').first().setInputFiles('hymn-photo.jpg'); await p.waitForSelector('[role=dialog] h2');
let last = '', n = 0; const reader = (async () => { while (await p.locator('[role=dialog] h2').count()) { const t = await p.evaluate(() => document.querySelector('[role=dialog]')?.innerText.replace(/\s+/g, ' ')).catch(() => ''); if (t && t.replace(/\d:\d\d/, '') !== last) { last = t.replace(/\d:\d\d/, ''); console.log(t.slice(0, 160)); await shot(`reading-${String(n++).padStart(2, '0')}`).catch(() => {}); } await wait(1500); } })();
await p.getByText(/measures? · \d+ notes/).waitFor({ timeout: 300000 }); await reader; console.log('read:', await p.getByText(/measures? · \d+ notes/).innerText()); await wait(800);
if (await p.getByRole('button', { name: /^pause$/i }).count()) await p.getByRole('button', { name: /^pause$/i }).last().click();
await p.locator('header h1 button').tap(); await p.keyboard.type('Old Hundredth'); await p.keyboard.press('Enter'); await wait(400);
for (const mode of ['Light', 'Dark']) {
  await p.getByRole('button', { name: mode, exact: true }).click(); await p.evaluate(() => scrollTo(0, 0)); await p.getByLabel('Restart from the beginning').last().click(); await p.getByRole('button', { name: /^play$/i }).last().click();
  for (let k = 1; k <= 6; k++) { await p.waitForFunction((k) => document.body.innerText.includes(`M. ${k}`), k, { timeout: 20000 }); await wait(500); await shot(`play-${mode}-${k}`.toLowerCase()); }
  await p.getByRole('button', { name: /^pause$/i }).last().click(); await wait(300); }
await p.getByLabel('Back to Practice Buddy home').click(); await wait(800); await shot('start-dark'); await browser.close(); process.exit(0);
