import { afterEach, describe, expect, test } from 'bun:test'

import { cacheUsage, clearCache } from '@/app/cache/usage'

import { mockAppLocalData } from '#tests/helpers/tauri/fs'
import { clearTauriMocks } from '#tests/helpers/tauri/mocks'

afterEach(async () => {
  await clearTauriMocks()
})

function sized(size: number) {
  return new Uint8Array(size)
}

describe('cache usage', () => {
  test('sizes downloaded fonts, recent file previews, and everything else apart', async () => {
    await mockAppLocalData({
      'cache/v1/font-cache/v2/files/a': sized(4000),
      'cache/v1/font-cache/v2/metadata/b': sized(100),
      'cache/v1/font-cache/v1/files/old.ttf': sized(900),
      'cache/v1/recent-file-thumbnails/v4/c.png': sized(300),
      'cache/v1/models-dev/catalog': sized(50)
    })

    const usage = await cacheUsage()

    expect(usage?.fonts).toMatchObject({ files: 3, bytes: 5000 })
    expect(usage?.previews).toMatchObject({ files: 1, bytes: 300 })
    expect(usage?.other).toMatchObject({ files: 1, bytes: 50 })
  })

  test('clearing empties the cache folder and nothing outside it', async () => {
    const files = await mockAppLocalData({
      'cache/v1/font-cache/v2/files/a': sized(4000),
      'cache/v1/models-dev/catalog': sized(50),
      'settings/preferences.json': sized(10)
    })

    await clearCache()

    expect([...files.keys()]).toEqual(['settings/preferences.json'])
    expect((await cacheUsage())?.fonts.bytes).toBe(0)
  })

  test('reports no cache outside the desktop app', async () => {
    await expect(cacheUsage()).resolves.toBeNull()
  })
})
