const DATABASE = 'threadlab-local-studio';
const STORE = 'studio-data';
const GARMENTS = 'garment-library';

export type SavedGarment = {
  id: string;
  name: string;
  detail: string;
  type: 'glb' | 'fbx';
  file: Blob;
  thumbnail: string;
  createdAt: number;
};

export type RecoveryCopy = { savedAt: number; name: string; project: Blob };

async function localRequest<T>(mode: IDBTransactionMode, makeRequest: (store: IDBObjectStore) => IDBRequest<T>, storeName = STORE) {
  const database = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 2);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE)) request.result.createObjectStore(STORE);
      if (!request.result.objectStoreNames.contains(GARMENTS)) request.result.createObjectStore(GARMENTS, { keyPath: 'id' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? Error('Local project storage is unavailable.'));
  });
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = database.transaction(storeName, mode);
      const request = makeRequest(transaction.objectStore(storeName));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = () => reject(request.error ?? transaction.error ?? Error('Could not update local project storage.'));
    });
  } finally {
    database.close();
  }
}

export function readLocalStudio<T>(key: 'recovery' | 'colorways') {
  return localRequest<T | undefined>('readonly', store => store.get(key));
}

export async function writeLocalStudio<T>(key: 'recovery' | 'colorways', value: T) {
  await localRequest('readwrite', store => store.put(value, key));
}

export function listSavedGarments() {
  return localRequest<SavedGarment[]>('readonly', store => store.getAll(), GARMENTS);
}

export async function saveGarment(garment: SavedGarment) {
  await localRequest('readwrite', store => store.put(garment), GARMENTS);
}
