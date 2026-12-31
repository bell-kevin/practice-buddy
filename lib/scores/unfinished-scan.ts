/**
 * Keeps a scan that is under way, so that it can go on after the browser
 * closed the page in the middle of it. Phones do that to pages nobody is
 * looking at, and to any page that takes too much memory.
 *
 * The file and every page that is already read wait in the browser's cache,
 * and a note in localStorage says how the scan stood when it stopped.
 */
import type { ReaderKind } from './reader-models';

interface Note {
  /** What the page was being read on. */
  on: ReaderKind;
  /** Whether the page was out of sight, or being left. */
  away: boolean;
  /** How often the browser has closed it in full view since a page was last finished. */
  restarts: number;
  /** Missing from notes made before the timer was added. */
  startedAt?: number;
  at: number;
}

const NOTE_KEY = 'practice-buddy:unfinished-scan';
const STORE = 'practice-buddy-unfinished-scan';
const FILE = 'https://scan.practice-buddy.invalid/file';
const pageKey = (index: number) => `https://scan.practice-buddy.invalid/page/${index}`;
/** Someone who comes back after this long has moved on. */
const FORGET_AFTER_MS = 24 * 3600 * 1000;

let resumed: File | null = null;

/** Storage can be full or switched off. The scan then still works, but cannot be picked up. */
const attempt = <T>(work: () => Promise<T>): Promise<T | undefined> => work().catch(() => undefined);

const store = () => caches.open(STORE);

function readNote(): Note | null {
  try {
    return JSON.parse(localStorage.getItem(NOTE_KEY) ?? 'null') as Note | null;
  } catch {
    return null;
  }
}

function writeNote(note: Omit<Note, 'at'>) {
  try {
    localStorage.setItem(NOTE_KEY, JSON.stringify({ ...note, at: Date.now() }));
  } catch {
    // See attempt().
  }
}

export function noteScan(change: Partial<Note>) {
  const note = readNote();
  if (note) writeNote({ ...note, ...change });
}

/** Remembers `file` as the scan under way. The pages of a scan that goes on are kept. */
export async function beginScan(file: File, startedAt: number) {
  const restarts = (file === resumed && readNote()?.restarts) || 0;
  writeNote({ on: 'processor', away: document.hidden, restarts, startedAt });
  if (file === resumed) return;
  await attempt(async () => {
    await caches.delete(STORE);
    const headers = { 'Content-Type': file.type, 'X-Name': encodeURIComponent(file.name) };
    await (await store()).put(FILE, new Response(file, { headers }));
  });
}

/** Empty when the page had no music on it, undefined when it was not read yet. */
export const finishedPage = (index: number): Promise<string | undefined> =>
  attempt(async () => (await (await store()).match(pageKey(index)))?.text());

export async function keepPage(index: number, musicXml: string) {
  noteScan({ restarts: 0 });
  await attempt(async () => (await store()).put(pageKey(index), new Response(musicXml)));
}

export async function forgetScan() {
  resumed = null;
  try {
    localStorage.removeItem(NOTE_KEY);
  } catch {
    // See attempt().
  }
  await attempt(() => caches.delete(STORE));
}

export type Interrupted =
  /** The scan can go on with this file. `stoppedOn` is set when it ended in full view. */
  | { file: File; startedAt: number; stoppedOn: ReaderKind | null }
  /** It cannot go on, and why. */
  | { file: null; reason: 'memory' | 'gone' };

/** The scan that the browser closed the page on, if there is one. */
export async function interruptedScan(): Promise<Interrupted | null> {
  const note = readNote();
  if (!note) return null;
  if (Date.now() - note.at > FORGET_AFTER_MS) {
    await forgetScan();
    return null;
  }

  const restarts = note.restarts + (note.away ? 0 : 1);
  const kept = await attempt(async () => (await store()).match(FILE));
  const blob = restarts < 2 ? await attempt(async () => kept?.blob()) : undefined;
  if (!blob) {
    await forgetScan();
    return { file: null, reason: restarts ? 'memory' : 'gone' };
  }

  noteScan({ restarts });
  const name = decodeURIComponent(kept!.headers.get('X-Name') ?? 'Scan');
  resumed = new File([blob], name, { type: blob.type });
  return {
    file: resumed,
    startedAt: note.startedAt ?? note.at,
    stoppedOn: note.away ? null : note.on,
  };
}
