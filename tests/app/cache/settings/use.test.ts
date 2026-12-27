import { afterEach, describe, expect, test } from 'bun:test'

import { useCacheSettings } from '@/app/cache/settings/use'

import { mockAppLocalData } from '#tests/helpers/tauri/fs'
import { clearTauriMocks } from '#tests/helpers/tauri/mocks'

afterEach(async () => {
  await clearTauriMocks()
})

describe('cache settings', () => {
  test('a measurement still running when Clear starts does not bring the old sizes back', async () => {
    // The first measurement counts the font file, then stops at the catalogue until Clear and its
    // own measurement finish, so it ends holding the size of a file Clear removed.
    const reached = Promise.withResolvers<undefined>()
    const held = Promise.withResolvers<undefined>()
    let holding = true
    await mockAppLocalData(
      {
        'cache/v1/font-cache/v2/files/a': new Uint8Array(4000),
        'cache/v1/models-dev/catalog': new Uint8Array(50)
      },
      {
        beforeStat: (path) => {
          if (!holding || !path.includes('models-dev')) return undefined
          holding = false
          reached.resolve(undefined)
          return held.promise.then(() => undefined)
        }
      }
    )
    const settings = useCacheSettings()

    const first = settings.refresh()
    await reached.promise
    await settings.clear()
    held.resolve(undefined)
    await first

    expect(settings.outcome.value).toBe('cleared')
    expect(settings.usage.value?.fonts.bytes).toBe(0)
    expect(settings.usage.value?.other.bytes).toBe(0)
  })
})
