import type { Page } from '@playwright/test'

/**
 * Saves the active document to `name` in the page's origin private file system, as Save As does
 * with the file the person picks. Its handle is a real one: written in place, read again without
 * asking, and kept in IndexedDB, so a library published from it is found from other tabs.
 */
export async function saveToOriginFile(page: Page, name: string): Promise<void> {
  await page.evaluate(async (fileName) => {
    const original = window.showSaveFilePicker
    window.showSaveFilePicker = async () =>
      (await navigator.storage.getDirectory()).getFileHandle(fileName, { create: true })
    try {
      const store = window.openPencil?.getStore?.()
      if (!store) throw new Error('OpenPencil store not initialized')
      if (!(await store.saveFigFileAs())) throw new Error(`Could not save ${fileName}`)
    } finally {
      window.showSaveFilePicker = original
    }
  }, name)
}

/**
 * Has the Open dialog `pick` brings up choose `name` from the page's origin private file system,
 * as the person picks a file there; the browser's own dialog is back once it has, or `pick` fails.
 */
export async function pickOriginFile(
  page: Page,
  name: string,
  pick: () => Promise<void>
): Promise<void> {
  await page.evaluate((fileName) => {
    const original = window.showOpenFilePicker
    const picker = async () => {
      window.showOpenFilePicker = original
      return [await (await navigator.storage.getDirectory()).getFileHandle(fileName)]
    }
    // Kept with the stand-in, so a pick that never opened the dialog can put it back.
    Reflect.set(picker, 'original', original)
    window.showOpenFilePicker = picker
  }, name)
  try {
    await pick()
  } finally {
    await page.evaluate(() => {
      const current = window.showOpenFilePicker
      const original: unknown = current && Reflect.get(current, 'original')
      if (typeof original === 'function') {
        window.showOpenFilePicker = original as typeof window.showOpenFilePicker
      }
    })
  }
}

/** Forgets the library files the browser was given, as clearing its site data does. */
export async function forgetLibraryFiles(page: Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const request = indexedDB.open('open-pencil-library-files')
        request.onerror = () => reject(request.error)
        request.onsuccess = () => {
          const transaction = request.result.transaction('handles', 'readwrite')
          transaction.objectStore('handles').clear()
          transaction.oncomplete = () => {
            request.result.close()
            resolve()
          }
          transaction.onerror = () => reject(transaction.error)
        }
      })
  )
}
