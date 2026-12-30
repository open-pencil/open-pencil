import type { EditorPreparationEvents } from '@/app/editor/preparation/events'
import type {
  EditorPreparation,
  EditorPreparationFailure,
  EditorPreparationKind
} from '@/app/editor/preparation/types'

/** Preparations that put a document into the tab, which holds a placeholder until they do. */
const OPENING_KINDS: ReadonlySet<EditorPreparationKind> = new Set([
  'document-open',
  'document-reload',
  'recovery-restore',
  'storage-open',
  'demo-load'
])

/** Whether a preparation of `kind` puts a document into the tab. */
export function opensDocument(kind: EditorPreparationKind): boolean {
  return OPENING_KINDS.has(kind)
}

/** Failures before the document reaches the tab; later ones, such as drawing it, leave it in. */
const UNOPENED_FAILURES: ReadonlySet<EditorPreparationFailure['code']> = new Set([
  'read-failed',
  'decode-failed'
])

/** The editor's preparation in progress and the events that report how it ends. */
type PreparingEditor = {
  state: { preparation: EditorPreparation | null }
  onPreparationEvent<Event extends keyof EditorPreparationEvents>(
    event: Event,
    handler: EditorPreparationEvents[Event]
  ): () => void
}

/**
 * Resolves once the tab holds the document it is opening: at once when it opens none, true when
 * the open finished, and false when it failed before the document was in or was cancelled. Saving
 * waits for it, since until then the tab holds a placeholder, not the document.
 */
export function whenDocumentOpened(editor: PreparingEditor): Promise<boolean> {
  const opening = editor.state.preparation
  if (!opening || !OPENING_KINDS.has(opening.kind)) return Promise.resolve(true)
  return new Promise((resolve) => {
    const stops = [
      editor.onPreparationEvent('preparation:finished', (result) => {
        if (result.id !== opening.id) return
        stop()
        if (result.status === 'completed') resolve(true)
        // The preparation taking over, such as a page switch or another open, says whether the
        // document is in; it begins once this one is cancelled, so it is read a step later.
        else if (result.reason === 'superseded')
          resolve(Promise.resolve().then(() => whenDocumentOpened(editor)))
        else resolve(false)
      }),
      editor.onPreparationEvent('preparation:failed', (failure) => {
        if (failure.id !== opening.id) return
        stop()
        resolve(!UNOPENED_FAILURES.has(failure.code))
      })
    ]
    function stop() {
      for (const stopListening of stops) stopListening()
    }
  })
}
