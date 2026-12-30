import type { Page } from '@playwright/test'

/** Hold a file read until the test has changed the placement destination. */
export function holdPlacementRead(page: Page, name: string, createdNames: readonly string[] = []) {
  return page.evaluateHandle(
    ({ name, createdNames }) => {
      const original = Blob.prototype.text
      const started = Promise.withResolvers<true>()
      const ready = Promise.withResolvers<true>()
      const remaining = new Set(createdNames)
      const finished = Promise.withResolvers<true>()
      const editor = window.openPencil?.getStore?.()
      if (!editor) throw new Error('Editor missing')
      const off = editor.graph.onNodeEvents({
        created: (node) => {
          remaining.delete(node.name)
          if (remaining.size === 0) finished.resolve(true)
        }
      })
      if (remaining.size === 0) finished.resolve(true)
      Blob.prototype.text = function () {
        if (!(this instanceof File) || this.name !== name) return original.call(this)
        Blob.prototype.text = original
        started.resolve(true)
        return ready.promise.then(() => original.call(this))
      }
      return {
        started: started.promise,
        finished: finished.promise,
        release() {
          ready.resolve(true)
        },
        dispose() {
          Blob.prototype.text = original
          ready.resolve(true)
          off()
        }
      }
    },
    { name, createdNames }
  )
}
