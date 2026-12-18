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

test('V8 eval error header containing @ and Firefox named eval frames are classified as eval errors', async () => {
  const v8Err = new TypeError("({})['alice@example.com'] is not a function")
  v8Err.stack =
    "TypeError: ({})['alice@example.com'] is not a function\n" +
    '    at eval (eval at run (app.js:10:5), <anonymous>:1:27)'

  recordToolCompleted({ tool: 'eval', durationMs: 5, mutates: true, failed: true }, {}, v8Err)

  const [v8Event] = await diagnostics.list()
  expect(v8Event.level).toBe('warning')
  expect(v8Event.attributes.message).toBeUndefined()
  expect(v8Event.attributes.stack).toBeUndefined()

  await diagnostics.clear()

  const ffEvalErr = new ReferenceError('missingIdentifier is not defined')
  ffEvalErr.stack =
    'fail@http://localhost:5173/app.js line 10 > eval:1:18\n' +
    'run@http://localhost:5173/app.js:10:5'

  recordToolCompleted({ tool: 'eval', durationMs: 5, mutates: true, failed: true }, {}, ffEvalErr)

  const [ffEvalEvent] = await diagnostics.list()
  expect(ffEvalEvent.level).toBe('warning')
  expect(ffEvalEvent.attributes.message).toBeUndefined()

  await diagnostics.clear()

  const ffInternalErr = new ReferenceError('missingIdentifier is not defined')
  ffInternalErr.stack = 'fail@http://localhost:5173/src/app.ts:10:5'

  recordToolCompleted({ tool: 'eval', durationMs: 5, mutates: true, failed: true }, {}, ffInternalErr)

  const [ffInternalEvent] = await diagnostics.list()
  expect(ffInternalEvent.level).toBe('error')
  expect(ffInternalEvent.attributes.message).toBe('missingIdentifier is not defined')
})
