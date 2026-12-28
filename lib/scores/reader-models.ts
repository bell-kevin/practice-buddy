/**
 * Downloads the music reader's models so that nobody starts over. They arrive
 * in small pieces that the browser keeps, so a download that was cut off, by a
 * dark screen, a lost connection or a closed page, goes on where it stopped.
 *
 * The finished files go where homr-web looks before it downloads anything
 * itself. It checks their SHA-256 on every start, so a wrong file is caught
 * there. If any of this is not possible, homr-web simply downloads them.
 */

export type ReaderKind = 'graphics' | 'processor';

interface Model {
  path: string;
  bytes: number;
}

const PIECE_BYTES = 4_000_000;
const AT_ONCE = 3;
/** A connection that says nothing for this long is dead, even when no error came. */
const SILENCE_MS = 20_000;
const TRIES = 8;

const READY = 'homr-web-models';
const PIECES = 'practice-buddy-reader-pieces';
const LIST = 'https://pieces.practice-buddy.invalid/models.json';
const readyKey = (model: Model) =>
  `https://models.homr-web.invalid/${READY}/${model.path.split('/')[0]}`;
const pieceKey = (model: Model, from: number) =>
  `https://pieces.practice-buddy.invalid/${model.path.split('/')[0]}/${from}`;

type OnProgress = (doneMegabytes: number, ofMegabytes: number) => void;

/** The models did not arrive, and trying again later goes on from here. */
export class DownloadStopped extends Error {}

/** This web server cannot send part of a file. */
class WholeFilesOnly extends Error {}

/**
 * Rejects with DownloadStopped when the connection does not come back, and
 * with an AbortError when `signal` says so.
 */
export async function downloadModels(
  kind: ReaderKind,
  readerFiles: URL,
  signal: AbortSignal,
  onProgress: OnProgress
): Promise<void> {
  // One piece that fails for good also stops the ones on their way.
  const all = new AbortController();
  const stop = () => all.abort();
  signal.addEventListener('abort', stop);
  try {
    signal.throwIfAborted();
    await downloadInPieces(kind, readerFiles, all.signal, onProgress);
  } catch (cause) {
    signal.throwIfAborted();
    if (cause instanceof DownloadStopped) throw cause;
    console.warn('The music reader has to be downloaded in one go.', cause);
  } finally {
    signal.removeEventListener('abort', stop);
    stop();
  }
}

async function downloadInPieces(
  kind: ReaderKind,
  readerFiles: URL,
  signal: AbortSignal,
  onProgress: OnProgress
) {
  const ready = await caches.open(READY);
  const pieces = await caches.open(PIECES);
  const list = await keepTrying(signal, async () => {
    // Without a connection, the list from last time says that nothing is missing.
    const fresh = await fetch(new URL('models.json', readerFiles), { signal }).catch(() => null);
    if (fresh?.ok) await pieces.put(LIST, fresh.clone());
    const response = fresh ?? (await pieces.match(LIST));
    if (!response?.ok) throw new Error('The list of models did not arrive.');
    return (await response.json()) as Record<ReaderKind, Model[]>;
  });

  const missing: Model[] = [];
  for (const model of list[kind]) if (!(await ready.match(readyKey(model)))) missing.push(model);
  if (!missing.length) return;

  // The share of each piece that is here, whether it arrived now or earlier.
  const queue = missing.flatMap((model) =>
    Array.from({ length: Math.ceil(model.bytes / PIECE_BYTES) }, (_, index) => {
      const from = index * PIECE_BYTES;
      return { model, from, size: Math.min(PIECE_BYTES, model.bytes - from), here: 0 };
    })
  );
  const total = missing.reduce((sum, model) => sum + model.bytes, 0);
  const report = () => {
    if (signal.aborted) return;
    const done = queue.reduce((sum, piece) => sum + piece.here, 0);
    onProgress(Math.floor(done / 1e6), Math.round(total / 1e6));
  };
  report();

  const waiting = [...queue];
  const worker = async () => {
    for (let piece = waiting.shift(); piece; piece = waiting.shift()) {
      signal.throwIfAborted();
      const { model, from, size } = piece;
      const kept = await pieces.match(pieceKey(model, from));
      if ((await kept?.blob())?.size !== size) {
        const url = new URL(`models/${model.path}`, readerFiles);
        const blob = await keepTrying(signal, () =>
          fetchPiece(url, from, size, signal, (here) => {
            piece!.here = here;
            report();
          })
        );
        await pieces.put(pieceKey(model, from), new Response(blob));
      }
      piece.here = size;
      report();
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, worker));

  for (const model of missing) {
    const mine = queue.filter((piece) => piece.model === model);
    const parts = await Promise.all(
      mine.map(async ({ from }) => (await pieces.match(pieceKey(model, from)))!.blob())
    );
    await ready.put(readyKey(model), new Response(new Blob(parts)));
    for (const { from } of mine) await pieces.delete(pieceKey(model, from));
  }
}

async function fetchPiece(
  url: URL,
  from: number,
  size: number,
  signal: AbortSignal,
  onBytes: (here: number) => void
): Promise<Blob> {
  const attempt = new AbortController();
  const stop = () => attempt.abort();
  signal.addEventListener('abort', stop);
  let silence = window.setTimeout(stop, SILENCE_MS);
  try {
    const response = await fetch(url, {
      headers: { Range: `bytes=${from}-${from + size - 1}` },
      signal: attempt.signal,
      cache: 'no-store',
    });
    if (response.status === 200) throw new WholeFilesOnly();
    if (response.status !== 206 || !response.body) {
      throw new Error(`A piece of the music reader answered HTTP ${response.status}.`);
    }
    const parts: Uint8Array<ArrayBuffer>[] = [];
    let here = 0;
    const reader = response.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value);
      here += value.length;
      onBytes(here);
      window.clearTimeout(silence);
      silence = window.setTimeout(stop, SILENCE_MS);
    }
    if (here !== size) throw new Error('A piece of the music reader came incomplete.');
    return new Blob(parts);
  } finally {
    window.clearTimeout(silence);
    signal.removeEventListener('abort', stop);
  }
}

/** Failures while the page is out of sight do not count: the phone may have cut the connection. */
async function keepTrying<T>(signal: AbortSignal, work: () => Promise<T>): Promise<T> {
  for (let failures = 0; ; ) {
    let left = document.hidden;
    const noteLeaving = () => (left ||= document.hidden);
    document.addEventListener('visibilitychange', noteLeaving);
    try {
      signal.throwIfAborted();
      return await work();
    } catch (cause) {
      signal.throwIfAborted();
      if (cause instanceof WholeFilesOnly) throw cause;
      if (!left) failures += 1;
      if (failures === TRIES) {
        console.warn('The music reader did not arrive.', cause);
        throw new DownloadStopped();
      }
    } finally {
      document.removeEventListener('visibilitychange', noteLeaving);
    }
    await untilVisible(signal);
    await pause(left ? 300 : Math.min(8000, 500 * 2 ** failures), signal);
  }
}

export function untilVisible(signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const settle = () => {
      if (!signal.aborted && document.hidden) return;
      document.removeEventListener('visibilitychange', settle);
      signal.removeEventListener('abort', settle);
      if (signal.aborted) reject(signal.reason);
      else resolve();
    };
    document.addEventListener('visibilitychange', settle);
    signal.addEventListener('abort', settle);
    settle();
  });
}

function pause(milliseconds: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(done, milliseconds);
    function done() {
      window.clearTimeout(timer);
      window.removeEventListener('online', done);
      signal.removeEventListener('abort', done);
      if (signal.aborted) reject(signal.reason);
      else resolve();
    }
    window.addEventListener('online', done);
    signal.addEventListener('abort', done);
  });
}
