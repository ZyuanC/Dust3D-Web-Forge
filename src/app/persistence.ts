// Autosave the open document to IndexedDB so a page reload keeps the work.
// The .ds3 container carries the snapshot XML plus all assets (reference image,
// imported models), so restoring uses the same path as opening a file.

import type { EditorDocument } from '../document/document.ts';

const DB = 'dust3d-web';
const STORE = 'session';
const KEY = 'current';

export interface Session {
  bytes: Uint8Array;
  name: string;
  example: string;
  savedAt: number;
}

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE)) request.result.createObjectStore(STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function loadSession(): Promise<Session | undefined> {
  const db = await open();
  try {
    return await new Promise((resolve, reject) => {
      const request = db.transaction(STORE, 'readonly').objectStore(STORE).get(KEY);
      request.onsuccess = () => {
        const value = request.result as Session | undefined;
        resolve(value ? { ...value, bytes: new Uint8Array(value.bytes) } : undefined);
      };
      request.onerror = () => reject(request.error);
    });
  } finally {
    db.close();
  }
}

export async function saveSession(session: Session): Promise<void> {
  const db = await open();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put(session, KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

/** Builds the session record from a document; keeps the document's saved state intact. */
export function sessionOf(doc: EditorDocument, example: string): Session {
  return { bytes: doc.serializeDs3(), name: doc.name, example, savedAt: Date.now() };
}
