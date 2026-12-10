import { afterEach, describe, expect, test } from 'bun:test'

import {
  clearDownloadedFontCache,
  createTauriWebFontStore,
  downloadedFontCacheSummary
} from '@/app/editor/fonts/cache'

import { mockAppLocalData } from '#tests/helpers/tauri/fs'
import { clearTauriMocks } from '#tests/helpers/tauri/mocks'

const URL_A = 'https://fonts.gstatic.com/s/roboto/v51/a.woff2'
const URL_B = 'https://fonts.gstatic.com/s/roboto/v51/b.woff2'

afterEach(async () => {
  await clearTauriMocks()
})

function bytes(...values: number[]) {
  return Uint8Array.from(values).buffer
}

describe('desktop web font store', () => {
  test('keeps font files by the URL they came from', async () => {
    await mockAppLocalData()
    const store = createTauriWebFontStore()

    await store.writeFile(URL_A, bytes(1, 2, 3))

    const stored = await store.readFile(URL_A)
    expect(stored && [...new Uint8Array(stored)]).toEqual([1, 2, 3])
    await expect(store.readFile(URL_B)).resolves.toBeNull()
  })

  test('keeps provider metadata by key', async () => {
    await mockAppLocalData()
    const store = createTauriWebFontStore()
    const entry = { expires: 10, version: '1', data: { families: ['Roboto'] } }

    await store.writeMetadata('google:meta.json', entry)

    await expect(store.readMetadata('google:meta.json')).resolves.toEqual(entry)
    await expect(store.readMetadata('fontsource:meta.json')).resolves.toBeNull()
  })

  test('leaves no partial file behind a write', async () => {
    const files = await mockAppLocalData()
    const store = createTauriWebFontStore()

    await store.writeFile(URL_A, bytes(1))

    expect([...files.keys()].some((path) => path.endsWith('.tmp'))).toBe(false)
  })

  test('summarizes the stored font files', async () => {
    await mockAppLocalData()
    const store = createTauriWebFontStore()
    await store.writeFile(URL_A, bytes(1, 2))
    await store.writeFile(URL_B, bytes(3, 4, 5))
    await store.writeMetadata('google:meta.json', { data: {} })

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
    const store = createTauriWebFontStore()
    await store.writeFile(URL_A, bytes(1))
    await store.writeMetadata('google:meta.json', { data: {} })

    await clearDownloadedFontCache()

    expect(files.size).toBe(0)
  })
})
