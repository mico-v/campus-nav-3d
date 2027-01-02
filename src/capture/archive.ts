import type { Shot } from './model'

// Fetch thumbnails and metadata without reading every full-resolution photo.
export function archive() {
  const ready = new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open('shihu-field-camera', 1)
    req.onupgradeneeded = () => {
      req.result.createObjectStore('shots', { keyPath: 'id' })
      req.result.createObjectStore('images')
    }
    req.onerror = () => reject(req.error)
    req.onsuccess = () => resolve(req.result)
  })
  async function read<T>(table: string, id?: string) {
    const db = await ready
    return new Promise<T>((resolve, reject) => {
      const store = db.transaction(table).objectStore(table)
      const req = id ? store.get(id) : store.getAll()
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error)
    })
  }
  async function change(write: (tx: IDBTransaction) => void) {
    const db = await ready
    return new Promise<void>((resolve, reject) => {
      const tx = db.transaction(['shots', 'images'], 'readwrite')
      tx.oncomplete = () => resolve()
      tx.onabort = () => reject(tx.error)
      try {
        write(tx)
      } catch (e) {
        tx.abort()
        reject(e)
      }
    })
  }
  return {
    list: () => read<Shot[]>('shots'),
    photo: (id: string) => read<Blob>('images', id),
    save: (s: Shot, image?: Blob) =>
      change((tx) => {
        tx.objectStore('shots').put(s)
        if (image) tx.objectStore('images').add(image, s.id)
      }),
    remove: (id: string) =>
      change((tx) => {
        tx.objectStore('shots').delete(id)
        tx.objectStore('images').delete(id)
      }),
  }
}
