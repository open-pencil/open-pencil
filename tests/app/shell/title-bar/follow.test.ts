import { afterEach, describe, expect, test } from 'bun:test'

import * as v from 'valibot'

import { followDesktopValue } from '@/app/shell/title-bar/follow'

import { clearTauriMocks, installTauriMockWindow } from '#tests/helpers/tauri/mocks'

/** Answers `read` with `answer` once `release` resolves, so a test can announce before it. */
async function mockRead(answer: string, release: Promise<void>) {
  installTauriMockWindow()
  const { mockIPC } = await import('@tauri-apps/api/mocks')
  mockIPC(
    async (cmd) => {
      if (cmd !== 'read') return null
      await release
      return answer
    },
    { shouldMockEvents: true }
  )
}

afterEach(async () => {
  await clearTauriMocks()
})

describe('followDesktopValue', () => {
  test('applies the value it reads, then each one announced', async () => {
    await mockRead('read', Promise.resolve())
    const applied: string[] = []

    await followDesktopValue('read', 'changed', v.string(), (value) => applied.push(value))
    const { emit } = await import('@tauri-apps/api/event')
    await emit('changed', 'announced')

    expect(applied).toEqual(['read', 'announced'])
  })

  test('keeps a value announced while the read was answering', async () => {
    let release: (() => void) | undefined
    await mockRead(
      'stale',
      new Promise<void>((resolve) => {
        release = resolve
      })
    )
    const applied: string[] = []

    const following = followDesktopValue('read', 'changed', v.string(), (value) =>
      applied.push(value)
    )
    await new Promise((resolve) => {
      setTimeout(resolve, 0)
    })
    const { emit } = await import('@tauri-apps/api/event')
    await emit('changed', 'fresh')
    release?.()
    await following

    expect(applied).toEqual(['fresh'])
  })
})
