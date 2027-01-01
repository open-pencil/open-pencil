import { afterEach, beforeEach, expect, jest, test } from 'bun:test'

import type { PendingChange } from '@open-pencil/core'

import { createWaits } from '#vue/canvas/islands/waits'

beforeEach(() => {
  jest.useFakeTimers()
})
afterEach(() => {
  jest.useRealTimers()
})

const change: PendingChange = { key: 'loader', delay: 0.8, layer: 'Loader', interactionId: '5:1' }

test('a wait asked for again goes on, and one ended starts from the beginning', () => {
  const due: string[] = []
  const waits = createWaits(({ key }) => due.push(key))
  waits.start(change)
  jest.advanceTimersByTime(400)
  waits.start(change)
  waits.keep(() => true)
  jest.advanceTimersByTime(400)
  expect(due).toEqual(['loader'])

  waits.start(change)
  jest.advanceTimersByTime(400)
  waits.keep(() => false)
  waits.start(change)
  jest.advanceTimersByTime(400)
  expect(due).toEqual(['loader'])
  jest.advanceTimersByTime(400)
  expect(due).toEqual(['loader', 'loader'])

  waits.start(change)
  waits.stop()
  jest.advanceTimersByTime(800)
  expect(due).toHaveLength(2)
})
