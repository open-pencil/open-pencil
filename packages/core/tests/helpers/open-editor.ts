import { createEditor, type Editor } from '@open-pencil/core'

const cleanups: (() => void)[] = []

/** Runs `cleanup` with the next `disposeEditors`, after the editors opened before it close. */
export function disposeWithEditors(cleanup: () => void) {
  cleanups.push(cleanup)
}

/** An editor `disposeEditors` closes; a file that opens one passes that to its own `afterEach`. */
export function openEditor(...args: Parameters<typeof createEditor>): Editor {
  const editor = createEditor(...args)
  disposeWithEditors(() => editor.dispose())
  return editor
}

/**
 * Closes the editors, and what was opened with them, since the last call. Each file calls this in
 * its own `afterEach`: a hook registered here would run only for the first file to import it.
 */
export function disposeEditors() {
  for (const cleanup of cleanups.splice(0)) {
    cleanup()
  }
}
