import type { RecentScore, StoredScore } from './types';
import { scoreSummary } from './types';
import { isOldFileTitle, titleFromFile } from './title';

const DATABASE_NAME = 'practice-buddy';
const DATABASE_VERSION = 1;
const STORE_NAME = 'scores';

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('On-device storage is unavailable in this browser.'));
      return;
    }

    const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      const store = database.objectStoreNames.contains(STORE_NAME)
        ? request.transaction!.objectStore(STORE_NAME)
        : database.createObjectStore(STORE_NAME, { keyPath: 'id' });

      if (!store.indexNames.contains('openedAt')) {
        store.createIndex('openedAt', 'openedAt');
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Could not open local storage.'));
  });
}

async function transaction<T>(
  mode: IDBTransactionMode,
  operation: (store: IDBObjectStore, resolve: (value: T) => void, reject: (error: Error) => void) => void
) {
  const database = await openDatabase();

  return new Promise<T>((resolve, reject) => {
    const request = database.transaction(STORE_NAME, mode);
    const store = request.objectStore(STORE_NAME);
    const closeAndResolve = (value: T) => {
      database.close();
      resolve(value);
    };
    const closeAndReject = (error: Error) => {
      database.close();
      reject(error);
    };

    request.onerror = () =>
      closeAndReject(request.error || new Error('On-device storage failed.'));
    operation(store, closeAndResolve, closeAndReject);
  });
}

/** Scans kept by earlier versions are called by their file's name, however long the number. */
const withTitle = (score: StoredScore): StoredScore =>
  isOldFileTitle(score.title, score.fileName)
    ? { ...score, title: titleFromFile(score.fileName, score.createdAt) }
    : score;

export async function saveScore(score: StoredScore): Promise<void> {
  return transaction('readwrite', (store, resolve, reject) => {
    const request = store.put(score);
    request.onsuccess = () => resolve();
    request.onerror = () =>
      reject(request.error || new Error('Could not save this score on your device.'));
  });
}

export async function loadScore(id: string): Promise<StoredScore | null> {
  return transaction('readonly', (store, resolve, reject) => {
    const request = store.get(id);
    request.onsuccess = () => {
      const score = request.result as StoredScore | undefined;
      resolve(score ? withTitle(score) : null);
    };
    request.onerror = () =>
      reject(request.error || new Error('Could not open this saved score.'));
  });
}

export async function listRecentScores(limit = 6): Promise<RecentScore[]> {
  return transaction('readonly', (store, resolve, reject) => {
    const request = store.getAll();
    request.onsuccess = () => {
      const scores = (request.result as StoredScore[])
        .sort((a, b) => b.openedAt - a.openedAt)
        .slice(0, limit)
        .map((score) => scoreSummary(withTitle(score)));
      resolve(scores);
    };
    request.onerror = () =>
      reject(request.error || new Error('Could not read recent scores.'));
  });
}

export async function removeScore(id: string): Promise<void> {
  return transaction('readwrite', (store, resolve, reject) => {
    const request = store.delete(id);
    request.onsuccess = () => resolve();
    request.onerror = () =>
      reject(request.error || new Error('Could not remove this score.'));
  });
}

export async function clearScores(): Promise<void> {
  return transaction('readwrite', (store, resolve, reject) => {
    const request = store.clear();
    request.onsuccess = () => resolve();
    request.onerror = () =>
      reject(request.error || new Error('Could not clear recent scores.'));
  });
}
