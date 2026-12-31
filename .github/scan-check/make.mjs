// Turns the test pieces into the pages a person would bring: a clean scan, a PDF and a crooked phone photo.
import createVerovioModule from 'verovio/wasm'; import { VerovioToolkit } from 'verovio/esm';
import { chromium } from 'playwright-core'; import { readFileSync, writeFileSync, existsSync } from 'node:fs';
const [W, OUT] = process.argv.slice(2);
const V = await createVerovioModule(); const browser = await chromium.launch({ channel: 'chrome' });
for (const name of ['melody', 'cello', 'hymn', 'piano']) {
  const tk = new VerovioToolkit(V);
  tk.setOptions({ pageWidth: 2100, pageHeight: 2970, scale: 100, pageMarginLeft: 150, pageMarginRight: 150, pageMarginTop: 180, header: 'auto', footer: 'none', breaks: 'auto', adjustPageHeight: false, unit: 9 });
  tk.loadData(readFileSync(`${W}/truth/${name}.musicxml`, 'utf8'));
  const svg = tk.renderToSVG(1); writeFileSync(`${W}/${name}.svg`, svg); console.log(name, 'pages', tk.getPageCount());
  const p = await browser.newPage({ viewport: { width: 2100, height: 2970 } });
  await p.setContent(`<body style="margin:0;background:#fff">${svg}`); await p.screenshot({ path: `${W}/${name}.png` });
  await p.setContent(`<style>@page{size:210mm 297mm;margin:0}svg{width:210mm;height:297mm}body{margin:0}</style>${svg}`);
  await p.pdf({ path: `${W}/${name}.pdf`, width: '210mm', height: '297mm', printBackground: true });
  await p.close();
}
// A sheet on a table, shot by hand: turned, tilted, unevenly lit, a little soft, saved as JPEG.
const photo = async (name, { turn, x, y, blur, width, height, quality }) => {
  const p = await browser.newPage({ viewport: { width, height } }); const png = readFileSync([`${W}/${name}.png`, `${W}/${name}.jpg`].find(existsSync)).toString('base64');
  await p.setContent(`<body style="margin:0;overflow:hidden;background:#6b4a32;background-image:repeating-linear-gradient(92deg,#0002 0 9px,#fff1 9px 23px,#0001 23px 60px);perspective:${height * 1.1}px">
   <div style="position:absolute;left:6%;top:4%;width:88%;transform:rotate(${turn}deg) rotateX(${x}deg) rotateY(${y}deg);box-shadow:20px 30px 60px #0009;filter:blur(${blur}px)"><img style="width:100%;display:block;filter:sepia(.18) contrast(.88) brightness(.96)" src="data:image/png;base64,${png}"></div>
   <div style="position:absolute;inset:0;background:linear-gradient(115deg,#0000 35%,#0006 100%),radial-gradient(circle at 25% 20%,#fff3,#0000 45%)"></div>`);
  await p.waitForTimeout(500); await p.screenshot({ path: `${W}/${name}-photo.jpg`, type: 'jpeg', quality }); await p.close();
};
await photo('hymn', { turn: -2, x: 8, y: 5, blur: .8, width: 2268, height: 3024, quality: 75 });
{ // The same photo as the camera stores it when the phone is upright: pixels lying on their side.
  const p = await browser.newPage({ viewport: { width: 3024, height: 2268 } });
  await p.setContent(`<body style="margin:0;overflow:hidden"><img style="position:absolute;left:0;top:2268px;transform-origin:0 0;transform:rotate(-90deg);width:2268px" src="data:image/jpeg;base64,${readFileSync(`${W}/hymn-photo.jpg`).toString('base64')}">`);
  await p.waitForTimeout(500); await p.screenshot({ path: `${W}/hymn-turned.jpg`, type: 'jpeg', quality: 85 }); await p.close(); }
await photo('minuet', { turn: -4, x: 16, y: -9, blur: 1.8, width: 2268, height: 3024, quality: 60 });
if (existsSync(`${W}/dykes.jpg`)) await photo('dykes', { turn: 2, x: 9, y: 8, blur: 1.2, width: 2268, height: 3024, quality: 70 });
for (const n of ['minuet-photo', 'hymn-photo', 'hymn-turned', 'dykes', 'dykes-photo', 'gutenberg']) { const f = [`${W}/${n}.png`, `${W}/${n}.jpg`].find(existsSync); if (!f) continue; const p = await browser.newPage({ viewport: { width: 700, height: 990 } }); const e = f.endsWith('png') ? 'png' : 'jpeg';
  await p.setContent(`<body style="margin:0"><img style="width:700px" src="data:image/${e};base64,${readFileSync(f).toString('base64')}">`); await p.waitForTimeout(200); await p.screenshot({ path: `${OUT}/${n}.jpg`, type: 'jpeg', quality: 70 }); await p.close(); }
await browser.close();
