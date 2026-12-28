/**
 * Reads a photo or PDF of printed music on this device.
 *
 * The recognition is homr, running in a Web Worker through its browser port,
 * homr-web. Nothing is uploaded. The models are fetched from this site the
 * first time and kept by the browser. Everything here loads on demand, so a
 * visitor who only opens MusicXML never downloads any of it.
 */

import type { Backend, Progress, Recognizer } from 'homr-web';

/** What the reader is doing now, in words for the person waiting. */
export interface ScanStep {
  title: string;
  detail: string;
}

export interface ScanOptions {
  signal: AbortSignal;
  onStep: (step: ScanStep) => void;
}

const READER_FILES = new URL('reader/', document.baseURI);
/** homr gains nothing from a larger image, and a phone runs out of memory. */
const LONGEST_SIDE = 3000;
const MAX_PAGES = 12;

const cancelled = () => new DOMException('Recognition cancelled.', 'AbortError');

/**
 * Returns the score as MusicXML. Rejects with an `AbortError` when cancelled,
 * and otherwise with a message meant for the reader of the page.
 */
export async function readScan(file: File, { signal, onStep }: ScanOptions): Promise<string> {
  const pages = await openPages(file);
  if (pages.count > MAX_PAGES) {
    throw new Error(
      `This PDF has ${pages.count} pages, and ${MAX_PAGES} is the most that can be read at once.`
    );
  }

  // A phone that dims its screen halfway also stops the reader.
  const awake = await navigator.wakeLock?.request('screen').catch(() => null);
  const read: string[] = [];
  let problem = '';
  try {
    for (let index = 0; index < pages.count; index++) {
      if (signal.aborted) throw cancelled();
      const title =
        pages.count > 1 ? `Reading page ${index + 1} of ${pages.count}` : 'Reading the notes';
      onStep({ title, detail: 'Getting the page ready…' });

      const result = await readPage(await pages.render(index), signal, (detail) =>
        onStep({ title, detail })
      );
      if (result.ok) read.push(result.musicXml);
      // A cover or a page of text has no music on it, which is no reason to
      // give up on the pages that do.
      else if (result.error === 'not_music') problem = messageFor(result.error);
      else throw new Error(messageFor(result.error));
    }
  } finally {
    await awake?.release();
  }

  if (!read.length) throw new Error(problem);
  return joinPages(read);
}

/* ---------------------------------------------------------------- Pages -- */

interface Pages {
  count: number;
  render: (index: number) => Promise<ImageBitmap>;
}

const isPdf = (file: File) => file.type === 'application/pdf' || /\.pdf$/i.test(file.name);

async function openPages(file: File): Promise<Pages> {
  if (isPdf(file)) return openPdf(file);
  let photo: ImageBitmap;
  try {
    photo = await createImageBitmap(file);
  } catch {
    throw new Error('This browser cannot open that kind of picture. Try a JPG, PNG, or PDF.');
  }
  return {
    count: 1,
    render: async () => {
      const scale = Math.min(1, LONGEST_SIDE / Math.max(photo.width, photo.height));
      return onWhite(photo.width * scale, photo.height * scale, (context, width, height) => {
        context.drawImage(photo, 0, 0, width, height);
        photo.close();
      });
    },
  };
}

async function openPdf(file: File): Promise<Pages> {
  // The legacy build carries the polyfills that phones a year or two old need.
  const [pdf, { default: workerUrl }] = await Promise.all([
    import('pdfjs-dist/legacy/build/pdf.mjs'),
    import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'),
  ]);
  pdf.GlobalWorkerOptions.workerSrc = workerUrl;

  let document;
  try {
    document = await pdf.getDocument({
      data: await file.arrayBuffer(),
      wasmUrl: new URL('pdf/', READER_FILES).href,
    }).promise;
  } catch (error) {
    throw new Error(
      (error as Error)?.name === 'PasswordException'
        ? 'This PDF is locked with a password. Save an unlocked copy and try again.'
        : 'This PDF could not be opened. It may be damaged.'
    );
  }

  return {
    count: document.numPages,
    render: async (index) => {
      const page = await document.getPage(index + 1);
      const { width, height } = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: LONGEST_SIDE / Math.max(width, height) });
      return onWhite(viewport.width, viewport.height, async (context) => {
        await page.render({ canvas: context.canvas, canvasContext: context, viewport }).promise;
        page.cleanup();
      });
    },
  };
}

/** The reader ignores transparency, so a see-through PNG would come out black. */
async function onWhite(
  width: number,
  height: number,
  draw: (context: CanvasRenderingContext2D, width: number, height: number) => void | Promise<void>
): Promise<ImageBitmap> {
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width);
  canvas.height = Math.round(height);
  const context = canvas.getContext('2d', { alpha: false });
  if (!context) throw new Error('This browser could not prepare the page for reading.');
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.imageSmoothingQuality = 'high';
  await draw(context, canvas.width, canvas.height);
  const bitmap = await createImageBitmap(canvas);
  canvas.width = canvas.height = 0; // Frees the pixels now, not at the next collection.
  return bitmap;
}

/* --------------------------------------------------------------- Engine -- */

/** A line of music whose notes are known, and those notes. */
const CHECK_LINE = new URL('./reader-check.png', import.meta.url);
const CHECK_NOTES = 'B4 B4 C5 D5 D5 C5 B4 A4 G4 G4 A4 B4 B4 A4 A4';
const PROCESSOR: Backend = globalThis.crossOriginIsolated ? 'wasm-threads' : 'wasm';
/** A browser update can fix or break a graphics chip, so the choice is kept per version. */
const CHOICE_KEY = `practice-buddy:reader:${navigator.userAgent}`;

type Reading = { ok: true; musicXml: string } | { ok: false; error: string };

let engine: { recognizer: Recognizer; onGraphics: boolean } | null = null;

/**
 * Reads one page on the graphics chip where the browser offers one, because it
 * is several times faster, and otherwise on the processor.
 *
 * Some graphics chips run the models without an error and get the numbers
 * wrong, which looks like a page without music or, worse, like other music.
 * So a chip first has to read the check line, and one that cannot is not used.
 */
async function readPage(
  page: ImageBitmap,
  signal: AbortSignal,
  onDetail: (detail: string) => void
): Promise<Reading> {
  try {
    if (engine ? engine.onGraphics : recall(CHOICE_KEY) !== 'processor') {
      const reading = await readOnGraphics(page, signal, onDetail);
      if (reading) return reading;
      onDetail('Trying a slower way that works on more devices…');
    }
    if (!(await startEngine(PROCESSOR))) return { ok: false, error: 'engine_failed' };
    return await recognize(page, signal, onDetail);
  } finally {
    page.close();
  }
}

/** Resolves to null when the processor should read the page instead. */
async function readOnGraphics(
  page: ImageBitmap,
  signal: AbortSignal,
  onDetail: (detail: string) => void
): Promise<Reading | null> {
  if (!(await startEngine('webgpu'))) return null;

  if (engine?.onGraphics && recall(CHOICE_KEY) !== 'graphics') {
    const line = await recognize(await (await fetch(CHECK_LINE)).blob(), signal, onDetail);
    if (!line.ok && line.error === 'engine_missing') return line;
    const trusted = line.ok && notesIn(line.musicXml) === CHECK_NOTES;
    remember(CHOICE_KEY, trusted ? 'graphics' : 'processor');
    if (!trusted) return null;
  }

  const reading = await recognize(page, signal, onDetail);
  const engineBroke = !reading.ok && ['engine_failed', 'worker_lost'].includes(reading.error);
  return engineBroke ? null : reading;
}

/** One engine at a time: a phone does not have the memory for two. */
async function startEngine(prefer: Backend): Promise<boolean> {
  if (engine && (prefer === 'webgpu' || !engine.onGraphics)) return true;
  await engine?.recognizer.dispose();
  engine = null;
  try {
    const { createRecognizer } = await import('homr-web');
    const recognizer = await createRecognizer({ baseUrl: new URL('models/', READER_FILES), prefer });
    engine = { recognizer, onGraphics: recognizer.backend === 'webgpu' };
  } catch (cause) {
    console.warn(`The music reader did not start on ${prefer}.`, cause);
  }
  return engine !== null;
}

async function recognize(
  page: ImageBitmap | Blob,
  signal: AbortSignal,
  onDetail: (detail: string) => void
): Promise<Reading> {
  const { recognizer, onGraphics } = engine!;
  const result = await recognizer.recognizePage(page, {
    ocr: false,
    signal,
    onProgress: (progress) => onDetail(describe(progress, onGraphics)),
  });
  if (signal.aborted) throw cancelled();
  if (result.ok) return { ok: true, musicXml: result.musicXml };

  console.warn(`The music reader answered ${result.error} on ${recognizer.backend}.`, result.log);
  if (result.error === 'worker_lost') engine = null;
  const offline = result.error === 'engine_failed' && /failed to fetch/i.test(result.log);
  return { ok: false, error: offline ? 'engine_missing' : result.error };
}

const notesIn = (musicXml: string) =>
  Array.from(
    new DOMParser().parseFromString(musicXml, 'application/xml').querySelectorAll('pitch'),
    (pitch) =>
      `${pitch.querySelector('step')?.textContent}${pitch.querySelector('octave')?.textContent}`
  ).join(' ');

function recall(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null; // Storage can be blocked. The check then runs once per visit.
  }
}

function remember(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // See recall().
  }
}

function describe({ stage, done, total }: Progress, onGraphics: boolean): string {
  switch (stage) {
    case 'models': {
      // `total` also counts models for lyrics and chord names, which are not read here.
      const needed = onGraphics ? 102 : 157;
      return `Getting the music reader ready: ${Math.min(needed, Math.round(done / 1e6))} of ${needed} MB. It downloads once.`;
    }
    case 'segment':
      return 'Finding the staves…';
    case 'staff':
      return `Reading the notes: staff ${Math.min(done + 1, total)} of ${total}…`;
    default:
      return 'Working out the notation…';
  }
}

function messageFor(error: string): string {
  switch (error) {
    case 'not_music':
      return 'No printed music was found. A flat, sharp, evenly lit photo of one page works best.';
    case 'tablature_only':
      return 'This page only has tablature, which cannot be turned into sound yet.';
    case 'engine_missing':
      return 'The music reader could not be downloaded. Check your connection and try again.';
    default:
      return 'This device could not finish reading the page. Closing other tabs or cropping the photo to the music can help.';
  }
}

/* -------------------------------------------------------------- Joining -- */

/**
 * Puts the pages' measures one after another. Each page is read on its own,
 * so a page can have fewer parts than the others; its missing parts get empty
 * measures, which keeps the parts lined up.
 */
export function joinPages(pages: string[]): string {
  if (pages.length === 1) return pages[0];

  const documents = pages.map((xml) => new DOMParser().parseFromString(xml, 'application/xml'));
  const partsOf = (page: Document) => Array.from(page.querySelectorAll('score-partwise > part'));
  const measuresOf = (part?: Element) =>
    Array.from(part?.children ?? []).filter((child) => child.localName === 'measure');

  // The page with the most parts lends its part list to the whole score.
  const score = documents.reduce((most, page) =>
    partsOf(page).length > partsOf(most).length ? page : most
  );
  const measures = documents.map((page) => partsOf(page).map(measuresOf));

  partsOf(score).forEach((part, partIndex) => {
    part.replaceChildren();
    let number = 0;
    for (const page of measures) {
      const length = Math.max(0, ...page.map((list) => list.length));
      for (let index = 0; index < length; index++) {
        const source = page[partIndex]?.[index];
        const measure = source
          ? (score.importNode(source, true) as Element)
          : score.createElement('measure');
        measure.setAttribute('number', String(++number));
        part.append(measure);
      }
    }
  });

  return new XMLSerializer().serializeToString(score);
}
