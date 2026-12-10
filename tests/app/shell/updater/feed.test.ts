import { afterEach, describe, expect, test } from 'bun:test'

import { createDeferred } from '@open-pencil/std/async'
import { errorMessage } from '@open-pencil/std/errors'
import { isDeadline } from '@open-pencil/std/timing'

import { checkUpdateChannel } from '@/app/shell/updater/feed'

import { clearTauriMocks, mockTauriIPC } from '#tests/helpers/tauri/mocks'

const AVAILABLE_UPDATE = {
  rid: 9,
  currentVersion: '0.17.0',
  version: '0.18.0',
  body: '### Fixed\n\n- Release notes',
  rawJson: {}
}

const settle = () =>
  new Promise((resolve) => {
    setTimeout(resolve, 0)
  })

afterEach(async () => {
  await clearTauriMocks()
})

describe('checkUpdateChannel', () => {
  test('returns the update the desktop found', async () => {
    await mockTauriIPC(() => AVAILABLE_UPDATE)

    const update = await checkUpdateChannel('stable')

    expect(update?.version).toBe('0.18.0')
  })

  test('reports why the desktop could not check', async () => {
    await mockTauriIPC(() => {
      throw 'error sending request for url'
    })

    const error = await checkUpdateChannel('stable').catch((caught: unknown) => caught)

    expect(errorMessage(error)).toBe('error sending request for url')
  })

  test('fails a check the desktop never answers instead of waiting forever', async () => {
    const never = createDeferred<null>()
    await mockTauriIPC(() => never.promise)

    const error = await checkUpdateChannel('stable', 1).catch((caught: unknown) => caught)

    expect(isDeadline(error)).toBe(true)
  })

  test('closes an update that arrives after its check gave up', async () => {
    const late = createDeferred<typeof AVAILABLE_UPDATE>()
    const calls: Array<{ cmd: string; args: unknown }> = []
    await mockTauriIPC((cmd, args) => {
      calls.push({ cmd, args })
      return cmd === 'check_for_update' ? late.promise : null
    })

    await checkUpdateChannel('stable', 1).catch(() => undefined)
    late.resolve(AVAILABLE_UPDATE)
    await settle()

    expect(calls.map(({ cmd }) => cmd)).toEqual(['check_for_update', 'plugin:resources|close'])
    expect(calls[1]?.args).toEqual({ rid: AVAILABLE_UPDATE.rid })
  })
})
