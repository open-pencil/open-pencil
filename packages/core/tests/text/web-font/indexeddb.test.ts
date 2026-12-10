import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test'

import * as fakeIndexedDB from 'fake-indexeddb'

import { createIndexedDBFontStore, type IndexedDBFontStore } from '#core/text'

// The store reads IndexedDB from the page's globals; this file lends it fake ones and hands the
// globals back, so later files in the same process see none.
const lent = Object.keys(fakeIndexedDB).filter((name) => /^(IDB|indexedDB$)/.test(name))
const previous = new Map(lent.map((name) => [name, Reflect.get(globalThis, name)]))

beforeAll(() => {
  for (const name of lent) Reflect.set(globalThis, name, Reflect.get(fakeIndexedDB, name))
})

const opened: IndexedDBFontStore[] = []

/** A store on its own database, closed after the test whatever it asserted. */
function openStore(name: string): IndexedDBFontStore {
  const store = createIndexedDBFontStore(name)
  opened.push(store)
  return store
}

afterEach(async () => {
  await Promise.all(opened.splice(0).map((store) => store.close()))
})

afterAll(() => {
  for (const [name, value] of previous) {
    if (value === undefined) Reflect.deleteProperty(globalThis, name)
    else Reflect.set(globalThis, name, value)
  }
})

describe('IndexedDB font store', () => {
  test('keeps provider answers and font files, and counts only the files', async () => {
    const store = openStore('fonts-test-usage')
    await store.setItem('fonts:meta:google:meta.json', { expires: 1, data: { families: [] } })
    await store.setItemRaw('fonts:files:a', new Uint8Array([1, 2, 3]))
    await store.setItemRaw('fonts:files:b', new Uint8Array([4, 5]))

    await expect(store.getItem('fonts:meta:google:meta.json')).resolves.toEqual({
      expires: 1,
      data: { families: [] }
    })
    const file = await store.getItemRaw('fonts:files:a')
    expect(file instanceof Uint8Array ? [...file] : file).toEqual([1, 2, 3])
    await expect(store.usage()).resolves.toEqual({ files: 2, bytes: 5 })
  })

  test('reads nothing it was not given', async () => {
    const store = openStore('fonts-test-missing')
    await expect(store.getItem('fonts:meta:missing')).resolves.toBeNull()
    await expect(store.getItemRaw('fonts:files:missing')).resolves.toBeNull()
  })

  test('clearing removes files and provider answers', async () => {
    const store = openStore('fonts-test-clear')
    await store.setItem('fonts:meta:key', { data: 1 })
    await store.setItemRaw('fonts:files:a', new Uint8Array([1]))

    await store.clear()

    await expect(store.usage()).resolves.toEqual({ files: 0, bytes: 0 })
    await expect(store.getItem('fonts:meta:key')).resolves.toBeNull()
  })
})
