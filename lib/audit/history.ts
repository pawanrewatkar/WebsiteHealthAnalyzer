// Recent audits saved in this browser (IndexedDB). Nothing is stored on the server.
import type { PageResult } from '@/lib/types';
import type { A11yPageData, AuditDevice, AuditRow } from './types';

export const MAX_SAVED_AUDITS = 5;

export interface SavedAudit {
  id: string;
  savedAt: string;
  homepage: string;
  pages: { url: string; name: string }[];
  devices: AuditDevice[];
  ran: { defects: boolean; suggestions: boolean; a11y?: boolean };
  rows: AuditRow[];
  speed?: PageResult[];
  /** Accessibility report data (tab order, content notes, passed checks) and the previous round's issues. */
  a11yPages?: A11yPageData[];
  prevA11y?: { module: string; pageUrl: string }[];
}

const DB = 'website-health-analyzer';
const STORE = 'audits';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const req = fn(t.objectStore(STORE));
    t.oncomplete = () => {
      db.close();
      resolve(req ? req.result : undefined);
    };
    t.onerror = () => reject(t.error);
  });
}

/** All saved audits, newest first. */
export async function listAudits(): Promise<SavedAudit[]> {
  const all = ((await tx('readonly', (s) => s.getAll())) as SavedAudit[]) || [];
  return all.sort((a, b) => b.savedAt.localeCompare(a.savedAt));
}

/** Saves (or updates) an audit and keeps only the newest MAX_SAVED_AUDITS. */
export async function saveAudit(a: SavedAudit): Promise<void> {
  await tx('readwrite', (s) => s.put(a));
  const all = await listAudits();
  for (const old of all.slice(MAX_SAVED_AUDITS)) await deleteAudit(old.id);
}

export async function deleteAudit(id: string): Promise<void> {
  await tx('readwrite', (s) => s.delete(id));
}

export async function clearAudits(): Promise<void> {
  await tx('readwrite', (s) => s.clear());
}
