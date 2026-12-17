import { afterEach, beforeEach, expect, test } from 'bun:test'

import { SceneGraph } from '@open-pencil/scene-graph'

import { acquireDocumentEdit, watchDocumentTurns } from '@/app/automation/execution/lock'
import { createEditorStore, type EditorStore } from '@/app/editor/session/create'

let store: EditorStore

beforeEach(() => {
  Object.assign(globalThis, { window: { innerWidth: 1024, innerHeight: 768 } })
  store = createEditorStore(new SceneGraph())
})

afterEach(() => {
  store.dispose()
  Reflect.deleteProperty(globalThis, 'window')
})

test('tells a call when it queues and when its turn comes', async () => {
  const releaseFirst = await acquireDocumentEdit(store)
  const controller = new AbortController()
  const turns: string[] = []
  watchDocumentTurns(controller.signal, (turn) => turns.push(turn))

  const second = acquireDocumentEdit(store, controller.signal)
  await Promise.resolve()
  expect(turns).toEqual(['queued'])

  releaseFirst()
  const releaseSecond = await second
  expect(turns).toEqual(['queued', 'started'])
  releaseSecond()
})

test('a call whose turn cannot be reported gives the turn up', async () => {
  const controller = new AbortController()
  watchDocumentTurns(controller.signal, (turn) => {
    if (turn === 'started') throw new Error('connection closed')
  })

  await expect(acquireDocumentEdit(store, controller.signal)).rejects.toThrow('connection closed')
  const release = await acquireDocumentEdit(store)
  release()
})
