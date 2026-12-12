import { afterEach, describe, expect, test } from 'bun:test'

import {
  appWebFontStore,
  clearDownloadedFontCache,
  downloadedFontCacheSummary
} from '@/app/editor/fonts/cache'

import { mockAppLocalData } from '#tests/helpers/tauri/fs'
import { clearTauriMocks } from '#tests/helpers/tauri/mocks'

// Keys as Core writes them: a font file under a digest of its URL.
const FILE_A = 'fonts:files:aa11'
const FILE_B = 'fonts:files:bb22'

afterEach(async () => {
  await clearTauriMocks()
})

function bytes(...values: number[]) {
  return Uint8Array.from(values)
}

/** The desktop store; a test fails here rather than on a missing one. */
function desktopStore() {
  const store = appWebFontStore()
  if (!store) throw new Error('Expected the desktop font store')
  return store
}

describe('desktop web font store', () => {
  test('keeps font files and reads back only what it kept', async () => {
    await mockAppLocalData()
    const store = desktopStore()

    await store.setItemRaw(FILE_A, bytes(1, 2, 3))

    const stored = await store.getItemRaw(FILE_A)
    expect(stored instanceof ArrayBuffer ? [...new Uint8Array(stored)] : stored).toEqual([1, 2, 3])
    await expect(store.getItemRaw(FILE_B)).resolves.toBeNull()
  })

  test('keeps provider metadata by key', async () => {
    await mockAppLocalData()
    const store = desktopStore()
    const entry = { expires: 10, version: '1', data: { families: ['Roboto'] } }

    await store.setItem('fonts:meta:google:meta.json', entry)

    await expect(store.getItem('fonts:meta:google:meta.json')).resolves.toEqual(entry)
    await expect(store.getItem('fonts:meta:fontsource:meta.json')).resolves.toBeNull()
  })

  test('leaves no partial file behind a write', async () => {
    const files = await mockAppLocalData()
    const store = desktopStore()

    await store.setItemRaw(FILE_A, bytes(1))

    expect([...files.keys()].some((path) => path.endsWith('.tmp'))).toBe(false)
  })

  test('removes its temporary file when a write cannot finish', async () => {
    const files = await mockAppLocalData({}, { failRename: true })
    const store = desktopStore()

    await expect(store.setItemRaw(FILE_A, bytes(1))).rejects.toThrow('no space left')

    expect(files.size).toBe(0)
  })

  test('summarizes the stored font files', async () => {
    await mockAppLocalData()
    const store = desktopStore()
    await store.setItemRaw(FILE_A, bytes(1, 2))
    await store.setItemRaw(FILE_B, bytes(3, 4, 5))
    await store.setItem('fonts:meta:google:meta.json', { data: {} })

    const summary = await downloadedFontCacheSummary()
    expect(summary).toMatchObject({ count: 2, byteLength: 5 })
    expect(summary.updatedAt).not.toBeNull()
  })

  test('summarizes an empty store', async () => {
    await mockAppLocalData()

    await expect(downloadedFontCacheSummary()).resolves.toEqual({
      count: 0,
      byteLength: 0,
      updatedAt: null
    })
  })

  test('clearing drops stored files, metadata, and older stores', async () => {
    const files = await mockAppLocalData({
      'cache/v1/font-cache/v1/files/old.ttf': new Uint8Array([9])
    })
    const store = desktopStore()
    await store.setItemRaw(FILE_A, bytes(1))
    await store.setItem('fonts:meta:google:meta.json', { data: {} })

    await clearDownloadedFontCache()

    expect(files.size).toBe(0)
  })
})
