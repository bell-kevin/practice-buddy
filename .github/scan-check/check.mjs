// Draws the reader's own check line: four bars, tightly cropped, as small as the reader still reads well.
import createVerovioModule from 'verovio/wasm'; import { VerovioToolkit } from 'verovio/esm'; import { chromium } from 'playwright-core'; import { readFileSync } from 'node:fs';
const [IN, OUT] = process.argv.slice(2); const tk = new VerovioToolkit(await createVerovioModule());
tk.setOptions({ pageWidth: 1700, pageHeight: 600, scale: 100, pageMarginLeft: 60, pageMarginRight: 60, pageMarginTop: 60, pageMarginBottom: 60, header: 'none', footer: 'none', adjustPageHeight: true, breaks: 'none', adjustPageWidth: true, unit: 9 });
tk.loadData(readFileSync(IN, 'utf8')); const svg = tk.renderToSVG(1); const [, w, h] = svg.match(/width="([\d.]+)px" height="([\d.]+)px"/); console.log('check line', w, h);
const b = await chromium.launch({ channel: 'chrome' }); const p = await b.newPage({ viewport: { width: Math.ceil(w), height: Math.ceil(h) } }); await p.setContent(`<body style="margin:0;background:#fff">${svg}`); await p.screenshot({ path: OUT }); await b.close();
