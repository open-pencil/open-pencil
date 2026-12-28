import { describe, expect, test } from 'bun:test'

import { createEditorPreparationController } from '@/app/editor/preparation/controller'
import {
  createEditorPreparationEvents,
  type EditorPreparationEventName,
  type EditorPreparationEvents
} from '@/app/editor/preparation/events'
import { whenDocumentOpened } from '@/app/editor/preparation/opened'
import { createInitialAppEditorState } from '@/app/editor/session/types'

/** An editor's preparation state and events, as a store has them. */
function preparingEditor() {
  const state = createInitialAppEditorState('page')
  const events = createEditorPreparationEvents()
  const controller = createEditorPreparationController(state, events)
  const editor = {
    state,
    onPreparationEvent<Event extends EditorPreparationEventName>(
      event: Event,
      handler: EditorPreparationEvents[Event]
    ) {
      return events.on(event, handler)
    }
  }
  return { editor, controller }
}

/** Whether `promise` settled once every queued callback ran, however long its chain, and with what. */
async function settled<T>(promise: Promise<T>): Promise<{ done: boolean; value?: T }> {
  let outcome: { done: boolean; value?: T } = { done: false }
  void (async () => {
    outcome = { done: true, value: await promise }
  })()
  await new Promise((resolve) => {
    setImmediate(resolve)
  })
  return outcome
}

describe('whenDocumentOpened', () => {
  test('answers at once when nothing opens, or only a page is being prepared', async () => {
    const { editor, controller } = preparingEditor()
    expect(await whenDocumentOpened(editor)).toBe(true)
    controller.begin({ kind: 'page-switch' })
    expect(await whenDocumentOpened(editor)).toBe(true)
  })

  test('waits until a document opening is in', async () => {
    const { editor, controller } = preparingEditor()
    const load = controller.begin({ kind: 'document-open', subject: 'design_system.fig' })
    const opened = whenDocumentOpened(editor)
    expect((await settled(opened)).done).toBe(false)
    load.complete()
    expect(await opened).toBe(true)
  })

  test('says no when the open fails before the document is in, or is cancelled', async () => {
    const { editor, controller } = preparingEditor()
    const decoding = controller.begin({ kind: 'document-open' })
    const failed = whenDocumentOpened(editor)
    decoding.fail({ code: 'decode-failed', message: 'Not a .fig file', retryable: false })
    expect(await failed).toBe(false)

    const reading = controller.begin({ kind: 'storage-open' })
    const cancelled = whenDocumentOpened(editor)
    reading.cancel('tab-closed')
    expect(await cancelled).toBe(false)
  })

  test('refuses saves queued during a reload that retained the previous document', async () => {
    const { editor, controller } = preparingEditor()
    const reload = controller.begin({ kind: 'document-reload' })
    const opened = whenDocumentOpened(editor)
    expect((await settled(opened)).done).toBe(false)
    reload.cancel('retained-document')
    expect(await opened).toBe(false)
    expect(await whenDocumentOpened(editor)).toBe(true)
  })

  test('says yes when only drawing the opened document failed', async () => {
    const { editor, controller } = preparingEditor()
    const load = controller.begin({ kind: 'document-open' })
    const opened = whenDocumentOpened(editor)
    load.fail({ code: 'render-failed', message: 'No canvas', retryable: true })
    expect(await opened).toBe(true)
  })

  test('follows the preparation that takes over an open', async () => {
    const { editor, controller } = preparingEditor()
    controller.begin({ kind: 'document-open' })
    const switched = whenDocumentOpened(editor)
    controller.begin({ kind: 'page-switch' })
    expect(await switched).toBe(true)

    controller.begin({ kind: 'document-open' })
    const reopened = whenDocumentOpened(editor)
    const next = controller.begin({ kind: 'document-open' })
    expect((await settled(reopened)).done).toBe(false)
    next.complete()
    expect(await reopened).toBe(true)
  })
})
