import 'fake-indexeddb/auto'
import { beforeEach, expect, test } from 'bun:test'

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

test('an eval script TypeError or ReferenceError is a warning without message or stack', async () => {
  const err = new TypeError('document.getNodeById is not a function')
  err.stack =
    'TypeError: document.getNodeById is not a function\n' +
    '    at eval (eval at UM (http://tauri.localhost/assets/oneoff-1234.js:42:25622), <anonymous>:3:44)'

  recordToolCompleted({ tool: 'eval', durationMs: 5, mutates: true, failed: true }, {}, err)

  const [event] = await diagnostics.list()
  expect(event.level).toBe('warning')
  expect(event.attributes.errorName).toBe('TypeError')
  expect(event.attributes.message).toBeUndefined()
  expect(event.attributes.stack).toBeUndefined()
})

test('a network fetch TypeError is a warning without message or stack', async () => {
  const err = new TypeError('fetch failed', { cause: new Error('dns error') })

  recordToolCompleted({ ...run, failed: true }, {}, err)

  const [event] = await diagnostics.list()
  expect(event.level).toBe('warning')
  expect(event.attributes.errorName).toBe('TypeError')
  expect(event.attributes.message).toBeUndefined()
  expect(event.attributes.stack).toBeUndefined()
})
