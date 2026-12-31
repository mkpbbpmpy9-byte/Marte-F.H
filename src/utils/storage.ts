/**
 * Multi-layer persistence engine:
 * 1. Primary: Firebase Cloud Firestore (cloud database)
 * 2. Secondary: Authenticated server-side JSON backup (/api/portfolio)
 * 3. Client cache: IndexedDB & localStorage (portfolio metadata cache only — never image blobs)
 */
import { doc, getDoc, setDoc, deleteDoc } from 'firebase/firestore';
import { auth, db } from '../firebase';

const DB_NAME = 'portfolio_builder_db';
const STORE_NAME = 'portfolio_store';
const DATA_KEY = 'portfolio_current_state';

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !window.indexedDB) {
      reject(new Error('IndexedDB is not available'));
      return;
    }
    const request = window.indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      const idb = request.result;
      if (!idb.objectStoreNames.contains(STORE_NAME)) {
        idb.createObjectStore(STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function getBearerHeader(): Promise<Record<string, string>> {
  const user = auth.currentUser;
  if (!user || user.isAnonymous) return {};
  try {
    const token = await user.getIdToken();
    return token ? { Authorization: `Bearer ${token}` } : {};
  } catch {
    return {};
  }
}

/**
 * Recursively removes keys with `undefined` values because Firestore rejects
 * `undefined` field values inside nested objects/arrays.
 */
function stripUndefinedDeep<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefinedDeep(item)) as unknown as T;
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      if (val !== undefined) {
        out[key] = stripUndefinedDeep(val);
      }
    }
    return out as T;
  }
  return value;
}

/**
 * Saves portfolio state to Firebase Cloud Firestore and authenticated server backup.
 */
export async function savePortfolioToStorage(data: unknown): Promise<{ success: boolean; error?: string }> {
  let firestoreSuccess = false;
  let backendSuccess = false;
  let lastError = '';

  const user = auth.currentUser;
  const authHeaders = await getBearerHeader();
  const sanitizedData = stripUndefinedDeep(data);

  // 1. Save to Firebase Cloud Firestore (requires verified admin per firestore.rules)
  if (user && !user.isAnonymous) {
    try {
      const portfolioDocRef = doc(db, 'portfolio', 'content');
      await setDoc(
        portfolioDocRef,
        {
          ...(typeof sanitizedData === 'object' && sanitizedData !== null ? sanitizedData : {}),
          updatedAt: new Date().toISOString(),
          updatedBy: user.uid,
        },
        { merge: true }
      );
      firestoreSuccess = true;
    } catch (err: unknown) {
      console.warn('[Storage] Firestore save error:', err);
      lastError = err instanceof Error ? err.message : String(err);
    }
  } else {
    lastError = 'Sign in with your administrator Google account to save changes to the cloud.';
  }

  // 2. Save to authenticated Express server backup (/api/portfolio)
  if (authHeaders.Authorization) {
    try {
      const res = await fetch('/api/portfolio', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...authHeaders,
        },
        body: JSON.stringify({ data }),
      });
      if (res.ok) {
        backendSuccess = true;
      } else if (!firestoreSuccess) {
        const body = await res.json().catch(() => ({}));
        if (body?.error) lastError = body.error;
      }
    } catch (err: unknown) {
      console.warn('[Storage] Backend disk save error:', err);
    }
  }

  // 3. Cache locally in IndexedDB & localStorage only after successful cloud save
  if (firestoreSuccess || backendSuccess) {
    try {
      const idb = await openDB();
      await new Promise<void>((resolve, reject) => {
        const tx = idb.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        const req = store.put(data, DATA_KEY);
        req.onsuccess = () => resolve();
        req.onerror = () => reject(req.error);
      });
    } catch {
      try {
        localStorage.setItem(DATA_KEY, JSON.stringify(data));
      } catch {
        // quota limit
      }
    }
    return { success: true };
  }

  return { success: false, error: lastError || 'Failed to save to cloud database.' };
}

/**
 * Loads portfolio state: checks Firebase Firestore first, then server disk, then IndexedDB, then localStorage.
 */
export async function loadPortfolioFromStorage<T>(): Promise<T | null> {
  try {
    const portfolioDocRef = doc(db, 'portfolio', 'content');
    const docSnap = await getDoc(portfolioDocRef);
    if (docSnap.exists()) {
      const data = docSnap.data();
      if (data && data.profile && data.projects) {
        return data as T;
      }
    }
  } catch (err) {
    console.warn('[Storage] Could not read from Firebase Firestore, checking server backup:', err);
  }

  try {
    const res = await fetch('/api/portfolio');
    if (res.ok) {
      const json = await res.json();
      if (json && json.data && json.data.profile && json.data.projects) {
        return json.data as T;
      }
    }
  } catch (err) {
    console.warn('[Storage] Could not reach server backup, checking local cache:', err);
  }

  try {
    const idb = await openDB();
    const result = await new Promise<T | null>((resolve, reject) => {
      const tx = idb.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(DATA_KEY);
      req.onsuccess = () => resolve((req.result as T) || null);
      req.onerror = () => reject(req.error);
    });
    if (result) return result;
  } catch {
    // ignore
  }

  try {
    const fromLocal = localStorage.getItem(DATA_KEY);
    if (fromLocal) {
      return JSON.parse(fromLocal) as T;
    }
  } catch {
    // ignore
  }

  return null;
}

/**
 * Resets portfolio storage across Firestore, authenticated server backup, and local cache.
 */
export async function clearPortfolioStorage(): Promise<void> {
  const authHeaders = await getBearerHeader();
  try {
    await deleteDoc(doc(db, 'portfolio', 'content'));
  } catch {
    // ignore
  }

  if (authHeaders.Authorization) {
    try {
      await fetch('/api/reset-portfolio', {
        method: 'POST',
        headers: authHeaders,
      });
    } catch {
      // ignore
    }
  }

  try {
    const idb = await openDB();
    await new Promise<void>((resolve, reject) => {
      const tx = idb.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.delete(DATA_KEY);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } catch {
    // ignore
  }

  try {
    localStorage.removeItem(DATA_KEY);
  } catch {
    // ignore
  }
}
