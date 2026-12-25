import { onTestFinished } from 'bun:test'

import { createEditor, type Editor, type EditorOptions } from '@open-pencil/core'

/**
 * An editor for the running test, disposed after the test and its `afterEach` hooks. Never call it
 * from `beforeAll`, which would dispose the editor before the first test, nor outside a test.
 */
export function openTestEditor(options?: EditorOptions): Editor {
  const editor = createEditor(options)
  onTestFinished(() => editor.dispose())
  return editor
}
