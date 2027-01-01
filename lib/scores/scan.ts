/**
 * Reads a photo or PDF of printed music on this device.
 *
 * The recognition is homr, running in a Web Worker through its browser port,
 * homr-web. Nothing is uploaded. The models are fetched from this site the
 * first time and kept by the browser. Everything here loads on demand, so a
 * visitor who only opens MusicXML never downloads any of it.
 */

import type { Backend, Progress, Recognizer } from 'homr-web';
import { DownloadStopped, downloadModels, untilVisible, type ReaderKind } from './reader-models';
import { stayAwake } from '../stay-awake';
import {
  beginScan,
  finishedPage,
  forgetScan,
  interruptedScan as findInterrupted,
  keepPage,
  noteScan,
} from './unfinished-scan';

/** What the reader is doing now, in words for the person waiting. */
export interface ScanStep {
  title: string;
  detail: string;
}

export interface ScanOptions {
  signal: AbortSignal;
  onStep: (step: ScanStep) => void;
  /** Kept with the scan, so that one that goes on later still knows how long it has taken. */
  startedAt: number;
}

const READER_FILES = new URL('reader/', document.baseURI);
/** homr gains nothing from a larger image, and a phone runs out of memory. */
const LONGEST_SIDE = 3000;
const MAX_PAGES = 12;

const cancelled = () => new DOMException('Recognition cancelled.', 'AbortError');

/** Held while a scan runs, so that a second tab does not take the scan for an abandoned one. */
const LOCK = 'practice-buddy-scan';

/**
 * Returns the score as MusicXML. Rejects with an `AbortError` when cancelled,
 * and otherwise with a message meant for the reader of the page.
 */
export async function readScan(file: File, options: ScanOptions): Promise<string> {
  if (!navigator.locks) return readFile(file, options, true);
  return navigator.locks.request(LOCK, { ifAvailable: true }, (lock) =>
    readFile(file, options, lock !== null)
  );
}

/**
 * The scan that this browser did not get to finish because it closed the page,
 * to be handed to `readScan` again, or a message when that would not help.
 */
export async function interruptedScan(): Promise<
  { file: File; startedAt: number } | string | null
> {
  const locks = await navigator.locks?.query();
  if (locks?.held?.some(({ name }) => name === LOCK)) return null;
  const found = await findInterrupted();
  if (!found) return null;
  if (!found.file) {
    return found.reason === 'memory'
      ? 'Your browser closed the page while it was reading, most likely because this device ran low on memory. Close other apps and tabs and try again with one page, or use a computer.'
      : 'Your browser closed the page while it was reading. Please choose your music again.';
  }
  if (found.stoppedOn === 'graphics') remember(CHOICE_KEY, 'processor');
  return { file: found.file, startedAt: found.startedAt };
}

/** `keep` is false when another tab is scanning, because only one scan is kept at a time. */
async function readFile(
  file: File,
  { signal, onStep, startedAt }: ScanOptions,
  keep: boolean
): Promise<string> {
  const pages = await openPages(file);
  if (pages.count > MAX_PAGES) {
    throw new Error(
      `This PDF has ${pages.count} pages, and ${MAX_PAGES} is the most that can be read at once.`
    );
  }

  const letSleep = stayAwake();
  const noteAway = () => noteScan({ away: document.hidden });
  const noteLeaving = () => noteScan({ away: true });
  if (keep) {
    await beginScan(file, startedAt);
    document.addEventListener('visibilitychange', noteAway);
    window.addEventListener('pagehide', noteLeaving);
  }

  /** Empty when the page has no music on it. */
  const readIndex = async (index: number, again = false): Promise<string> => {
    const title =
      pages.count > 1
        ? `Reading page ${index + 1} of ${pages.count}${again ? ' again' : ''}`
        : 'Reading the notes';
    onStep({ title, detail: 'Getting the page ready…' });
    const result = await readPage(await pages.render(index, again), signal, (detail) =>
      onStep({ title, detail })
    );
    if (result.ok) return result.musicXml;
    // A cover or a page of text has no music on it, which is no reason to
    // give up on the pages that do.
    if (result.error === 'not_music') return '';
    throw new Error(messageFor(result.error));
  };

  const read: string[] = [];
  try {
    for (let index = 0; index < pages.count; index++) {
      if (signal.aborted) throw cancelled();
      let musicXml = keep ? await finishedPage(index) : undefined;
      if (musicXml === undefined) {
        musicXml = await readIndex(index);
        if (keep) await keepPage(index, musicXml);
      }
      read.push(musicXml);
    }

    for (const index of CAN_SOFTEN ? pagesShortOfStaves(read) : []) {
      const again = await readIndex(index, true).catch((error) => {
        if (signal.aborted) throw error;
        return ''; // The first reading is still there.
      });
      if (!isFuller(again, read[index])) continue;
      read[index] = again;
      if (keep) await keepPage(index, again);
    }
  } finally {
    letSleep();
    if (keep) {
      document.removeEventListener('visibilitychange', noteAway);
      window.removeEventListener('pagehide', noteLeaving);
      await forgetScan();
    }
  }

  const music = read.filter(Boolean);
  if (!music.length) throw new Error(messageFor('not_music'));
  return joinPages(music);
}

/* ------------------------------------------------------ Second readings -- */

const count = (musicXml: string) => {
  const page = new DOMParser().parseFromString(musicXml || '<none/>', 'application/xml');
  const parts = Array.from(page.querySelectorAll('score-partwise > part'));
  return {
    /** Staves that are played at the same time: two for piano. */
    staves: parts.reduce(
      (sum, part) => sum + Number(part.querySelector('staves')?.textContent ?? 1),
      0
    ),
    notes: page.querySelectorAll('pitch').length,
  };
};

/**
 * Now and then the reader overlooks a staff all the way down a page, such as
 * one hand of a piano piece. Such a page has fewer staves than most others.
 */
function pagesShortOfStaves(pages: string[]): number[] {
  const staves = pages.map((page) => count(page).staves);
  const pagesWith = (number: number) => staves.filter((other) => other === number).length;
  const [usual] = staves
    .filter((number) => number > 0)
    .sort((a, b) => pagesWith(b) - pagesWith(a) || b - a);
  return [...staves.keys()].filter((index) => staves[index] > 0 && staves[index] < usual);
}

function isFuller(reading: string, other: string): boolean {
  const [a, b] = [count(reading), count(other)];
  return a.staves > b.staves || (a.staves === b.staves && a.notes > b.notes);
}

/* ---------------------------------------------------------------- Pages -- */

interface Pages {
  count: number;
  /** `soft` blurs the page of a PDF a little, for a second reading. */
  render: (index: number, soft: boolean) => Promise<ImageBitmap>;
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
    render: async (index, soft) => {
      const page = await document.getPage(index + 1);
      const { width, height } = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: LONGEST_SIDE / Math.max(width, height) });
      return onWhite(viewport.width, viewport.height, async (context) => {
        await page.render({ canvas: context.canvas, canvasContext: context, viewport }).promise;
        page.cleanup();
        if (soft) soften(context);
      });
    },
  };
}

/** Safari has no filters for canvases. A second reading would bring nothing new there. */
const CAN_SOFTEN = 'filter' in CanvasRenderingContext2D.prototype;

/**
 * Blurs the page a little. The reader learned from photos and scans, and what
 * it overlooks on the razor-sharp page of a PDF it mostly finds on a soft one.
 */
function soften(context: CanvasRenderingContext2D) {
  context.filter = 'blur(2px)';
  context.drawImage(context.canvas, 0, 0);
  context.filter = 'none';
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
type OnDetail = (detail: string) => void;

let engine: { recognizer: Recognizer; kind: ReaderKind } | null = null;

/**
 * Reads one page on the graphics chip where the browser offers one, because it
 * is several times faster, and otherwise on the processor.
 *
 * A phone can take the chip, the connection or the worker away while its
 * screen is dark. That says nothing about the page or the chip, so the page is
 * then read again once someone is back.
 */
async function readPage(
  page: ImageBitmap,
  signal: AbortSignal,
  onDetail: OnDetail
): Promise<Reading> {
  try {
    for (;;) {
      const visit = watchVisit();
      try {
        const reading = await readOnce(page, signal, onDetail, visit);
        const broke = !reading.ok && ['engine_failed', 'worker_lost'].includes(reading.error);
        if (!broke || !visit.left) return reading;
      } finally {
        visit.end();
      }
      await untilVisible(signal);
      onDetail('Picking up where it left off…');
      await stopEngine();
    }
  } finally {
    page.close();
  }
}

/** Whether anyone looked away since this was made, and what to do when that changes. */
function watchVisit() {
  const visit = { left: document.hidden, onChange: () => {}, end: () => {} };
  const change = () => {
    visit.left ||= document.hidden;
    visit.onChange();
  };
  document.addEventListener('visibilitychange', change);
  visit.end = () => document.removeEventListener('visibilitychange', change);
  return visit;
}
type Visit = ReturnType<typeof watchVisit>;

async function readOnce(
  page: ImageBitmap,
  signal: AbortSignal,
  onDetail: OnDetail,
  visit: Visit
): Promise<Reading> {
  if (engine ? engine.kind === 'graphics' : recall(CHOICE_KEY) !== 'processor') {
    const reading = await readOnGraphics(page, signal, onDetail, visit);
    if (reading) return reading;
    onDetail('Trying a slower way that works on more devices…');
  }
  const start = await startEngine(PROCESSOR, signal, onDetail);
  return start.ok ? recognize(page, signal, onDetail, visit) : start;
}

/**
 * Resolves to null when the processor should read the page instead.
 *
 * Some graphics chips run the models without an error and get the numbers
 * wrong, which looks like a page without music or, worse, like other music.
 * So a chip first has to read the check line, and one that cannot is not used.
 */
async function readOnGraphics(
  page: ImageBitmap,
  signal: AbortSignal,
  onDetail: OnDetail,
  visit: Visit
): Promise<Reading | null> {
  const start = await startEngine('webgpu', signal, onDetail);
  if (!start.ok) return start.error === 'engine_missing' || visit.left ? start : null;

  if (engine?.kind === 'graphics' && recall(CHOICE_KEY) !== 'graphics') {
    const line = await recognize(
      await (await fetch(CHECK_LINE)).blob(),
      signal,
      () => onDetail('Checking the music reader…'),
      visit
    );
    if (!line.ok && visit.left) return line;
    const trusted = line.ok && notesIn(line.musicXml) === CHECK_NOTES;
    remember(CHOICE_KEY, trusted ? 'graphics' : 'processor');
    if (!trusted) return null;
  }

  const reading = await recognize(page, signal, onDetail, visit);
  const broke = !reading.ok && ['engine_failed', 'worker_lost'].includes(reading.error);
  return broke && !visit.left ? null : reading;
}

async function stopEngine() {
  await engine?.recognizer.dispose();
  engine = null;
}

/** One engine at a time: a phone does not have the memory for two. */
async function startEngine(
  prefer: Backend,
  signal: AbortSignal,
  onDetail: OnDetail
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (engine && (prefer === 'webgpu' || engine.kind === 'processor')) {
    noteScan({ on: engine.kind });
    return { ok: true };
  }
  await stopEngine();
  onDetail('Starting the music reader…');
  try {
    const { createRecognizer } = await import('homr-web');
    const recognizer = await createRecognizer({ baseUrl: new URL('models/', READER_FILES), prefer });
    engine = { recognizer, kind: recognizer.backend === 'webgpu' ? 'graphics' : 'processor' };
    noteScan({ on: engine.kind });
    await downloadModels(engine.kind, READER_FILES, signal, (done, total) =>
      onDetail(
        `Getting the music reader ready: ${done} of ${total} MB. This happens once, so Wi-Fi is best.`
      )
    );
    return { ok: true };
  } catch (cause) {
    if (signal.aborted) throw cancelled();
    await stopEngine();
    if (cause instanceof DownloadStopped) return { ok: false, error: 'engine_missing' };
    console.warn(`The music reader did not start on ${prefer}.`, cause);
    return { ok: false, error: 'engine_failed' };
  }
}

/** Someone is back, and the reader still says nothing: the phone has stopped it for good. */
const SILENT_MS = 90_000;

async function recognize(
  page: ImageBitmap | Blob,
  signal: AbortSignal,
  onDetail: OnDetail,
  visit: Visit
): Promise<Reading> {
  const { recognizer } = engine!;
  const attempt = new AbortController();
  const stop = () => attempt.abort();
  signal.addEventListener('abort', stop);
  let silence = 0;
  visit.onChange = () => {
    window.clearTimeout(silence);
    if (visit.left && !document.hidden) silence = window.setTimeout(stop, SILENT_MS);
  };

  const result = await recognizer.recognizePage(page, {
    ocr: false,
    signal: attempt.signal,
    onProgress: (progress) => {
      visit.onChange();
      onDetail(describe(progress));
    },
  });

  visit.onChange = () => {};
  window.clearTimeout(silence);
  signal.removeEventListener('abort', stop);
  if (signal.aborted) throw cancelled();
  if (result.ok) return { ok: true, musicXml: result.musicXml };

  const error = attempt.signal.aborted ? 'worker_lost' : result.error;
  console.warn(`The music reader answered ${error} on ${recognizer.backend}.`, result.log);
  if (error === 'worker_lost') engine = null;
  const offline = error === 'engine_failed' && /failed to fetch/i.test(result.log);
  return { ok: false, error: offline ? 'engine_missing' : error };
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

function describe({ stage, done, total }: Progress): string {
  switch (stage) {
    case 'models':
      return 'Starting the music reader…';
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
      return 'The music reader could not be downloaded. Check your connection and try again. It goes on from where it stopped.';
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
