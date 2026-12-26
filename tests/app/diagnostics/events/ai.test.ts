import 'fake-indexeddb/auto'
import { beforeEach, expect, test } from 'bun:test'

import { ScriptError } from '@open-pencil/core/tools'

import { diagnostics } from '@/app/diagnostics'
import { recordToolCompleted } from '@/app/diagnostics/events/ai'

const run = { tool: 'render', durationMs: 12, mutates: true }

beforeEach(async () => {
  await diagnostics.clear()
})

test('a tool that broke inside the engine is an error with its message and stack', async () => {
  recordToolCompleted({ ...run, failed: true }, {}, new TypeError('stops.map is not a function'))

  const [event] = await diagnostics.list()
  expect(event.level).toBe('error')
  expect(event.attributes).toMatchObject({
    errorName: 'TypeError',
    message: 'stops.map is not a function'
  })
  expect(String(event.attributes.stack)).toContain('TypeError')
})

test('a tool the model called wrongly is a warning without the message', async () => {
  recordToolCompleted({ ...run, failed: true }, {}, new Error('Node "Pricing card" not found'))

  const [event] = await diagnostics.list()
  expect(event.level).toBe('warning')
  expect(event.attributes.errorName).toBe('Error')
  expect(event.attributes.message).toBeUndefined()
  expect(event.attributes.stack).toBeUndefined()
})

test('a tool that succeeded is info', async () => {
  recordToolCompleted({ ...run, failed: false })

  const [event] = await diagnostics.list()
  expect(event.level).toBe('info')
  expect(event.attributes.errorName).toBeUndefined()
})

test('a script that broke is a warning without the message, though it threw a TypeError', async () => {
  const cause = new TypeError("Cannot read properties of null (reading 'alice@example.com')")
  recordToolCompleted({ ...run, tool: 'eval', failed: true }, {}, new ScriptError(cause))

  const [event] = await diagnostics.list()
  expect(event.level).toBe('warning')
  expect(event.attributes.errorName).toBe('ScriptError')
  expect(event.attributes.message).toBeUndefined()
  expect(event.attributes.stack).toBeUndefined()
})

test('a request that failed is a warning without the message', async () => {
  for (const message of ['fetch failed', 'Failed to fetch']) {
    await diagnostics.clear()
    recordToolCompleted({ ...run, failed: true }, {}, new TypeError(message))

    const [event] = await diagnostics.list()
    expect(event.level).toBe('warning')
    expect(event.attributes.errorName).toBe('TypeError')
    expect(event.attributes.message).toBeUndefined()
  }
})
