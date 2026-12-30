/**
 * Keeps signs that haven't been shared yet on this phone, pictures included, so
 * a long drive isn't lost when the browser closes the page to save memory. They
 * go away when they're shared, removed or three days old.
 */
import { KEEP_MS } from '../reader/trip.ts';
import type { Snap } from '../reader/trip.ts';

const STORE = 'signs';

let opened: Promise<IDBDatabase> | null = null;
const open = () => {
  opened ??= new Promise((done, failed) => {
    const request = indexedDB.open('nine-tenths', 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'id' });
    request.onsuccess = () => done(request.result);
    request.onerror = () => failed(request.error as DOMException);
  });
  return opened;
};

/** Saves a sign, or with null forgets it. A phone that won't store anything just doesn't. */
export async function keepSnap(snap: Snap | null, id: number) {
  try {
    const store = (await open()).transaction(STORE, 'readwrite').objectStore(STORE);
    if (snap) store.put({ ...snap, around: undefined });
    else store.delete(id);
  } catch {
    // A private window, or a full phone.
  }
}

export async function keptSnaps(now = Date.now()): Promise<Snap[]> {
  try {
    const store = (await open()).transaction(STORE, 'readwrite').objectStore(STORE);
    const all = await new Promise<Snap[]>((done, failed) => {
      const request = store.getAll() as IDBRequest<Snap[]>;
      request.onsuccess = () => done(request.result);
      request.onerror = () => failed(request.error as DOMException);
    });
    for (const old of all) if (old.at < now - KEEP_MS) store.delete(old.id);
    return all.filter((s) => s.at >= now - KEEP_MS);
  } catch {
    return [];
  }
}
