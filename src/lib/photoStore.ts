const DB_NAME = 'racktag-photos';
const STORE_NAME = 'hardwarePhotos';
const DB_VERSION = 1;

function openPhotoDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(STORE_NAME)) {
        database.createObjectStore(STORE_NAME, { keyPath: 'itemId' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Failed to open photo store'));
  });
}

export async function saveItemPhoto(itemId: string, dataUrl: string): Promise<void> {
  // 1. Cache locally in IndexedDB for offline PWA access
  try {
    const database = await openPhotoDb();
    await new Promise<void>((resolve, reject) => {
      const tx = database.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put({ itemId, dataUrl, savedAt: Date.now() });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Failed to save photo'));
    });
  } catch {
    // Non-fatal if browser blocks IndexedDB
  }

  // 2. Persist on self-hosted server so phone photos also show on desktop
  try {
    await fetch(`/api/photos/${encodeURIComponent(itemId)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dataUrl }),
    });
  } catch {
    // Offline: local IndexedDB copy still works
  }
}

export async function getItemPhoto(itemId: string): Promise<string | null> {
  // 1. Check local IndexedDB cache first
  try {
    const database = await openPhotoDb();
    const local = await new Promise<string | null>((resolve) => {
      const tx = database.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(itemId);
      req.onsuccess = () => {
        const record = req.result as { dataUrl?: string } | undefined;
        resolve(record?.dataUrl ?? null);
      };
      req.onerror = () => resolve(null);
    });
    if (local) return local;
  } catch {
    // Ignore IndexedDB errors
  }

  // 2. Check self-hosted server photo store
  try {
    const resp = await fetch(`/api/photos/${encodeURIComponent(itemId)}`);
    if (!resp.ok) return null;
    const blob = await resp.blob();
    return await new Promise<string | null>((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(typeof reader.result === 'string' ? reader.result : null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

export async function deleteItemPhoto(itemId: string): Promise<void> {
  try {
    const database = await openPhotoDb();
    await new Promise<void>((resolve) => {
      const tx = database.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(itemId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Ignore cleanup errors
  }
}

export async function compressImageFile(
  file: Blob,
  maxDimension = 1024,
  quality = 0.82
): Promise<{ dataUrl: string; mimeType: string }> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      let { width, height } = img;
      if (width > maxDimension || height > maxDimension) {
        if (width >= height) {
          height = Math.round((height * maxDimension) / width);
          width = maxDimension;
        } else {
          width = Math.round((width * maxDimension) / height);
          height = maxDimension;
        }
      }
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, width);
      canvas.height = Math.max(1, height);
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Canvas context unavailable'));
        return;
      }
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL('image/jpeg', quality);
      resolve({ dataUrl, mimeType: 'image/jpeg' });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Could not decode image file'));
    };
    img.src = url;
  });
}
