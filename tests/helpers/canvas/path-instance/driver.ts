import type { Page } from '@playwright/test'

import { pageScene, waitForSettledScene } from '#tests/helpers/canvas/page-scene'
import type * as PathInstanceScene from '#tests/helpers/canvas/path-instance/scene'

/** Edits a component's text on a path and reads back the copy of it in an instance. */
export function pathInstanceDriver(page: () => Page) {
  const scenes = pageScene<typeof PathInstanceScene>(
    page,
    '/tests/helpers/canvas/path-instance/scene.ts'
  )
  return {
    /** Strokes the instance's text thicker, types `text` in the component, and returns the copy. */
    async retype(text: string) {
      const scene = await scenes.build('createPathInstance')
      const copy = await page().evaluate(
        ({ mainId, copyId, thickStrokes, text }) => {
          const store = window.openPencil?.getStore?.()
          if (!store) throw new Error('OpenPencil store not initialized')
          store.updateNodeWithUndo(copyId, { strokes: thickStrokes, strokeWeight: 4 })
          store.updateNodeWithUndo(mainId, { text })
          store.flushComponentSync()
          const node = store.graph.getNode(copyId)
          return { text: node?.text, weight: node?.strokeWeight, onPath: !!node?.textPathData }
        },
        { ...scene, text }
      )
      await waitForSettledScene(page())
      return copy
    }
  }
}
