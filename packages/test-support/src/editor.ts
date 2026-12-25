import { onTestFinished } from 'bun:test'

import { createEditor, type Editor, type EditorOptions } from '@open-pencil/core'

/**
 * An editor for the running test, disposed when the test finishes. Call it from a test, or from
 * what the test calls: an editor made in `beforeEach` or at a file's top level has no test to
 * finish and disposes itself.
 */
export function openTestEditor(options?: EditorOptions): Editor {
  const editor = createEditor(options)
  onTestFinished(() => editor.dispose())
  return editor
}
