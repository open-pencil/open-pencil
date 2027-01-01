import type { CanvasHelper } from '#tests/helpers/canvas'
import type * as LargeGroupScenes from '#tests/helpers/canvas/large-group/scene'
import { pageScene, waitForSettledScene } from '#tests/helpers/canvas/page-scene'

/** Draws frames on the open page, then groups them as a person does. */
export function largeGroupDriver(canvas: () => CanvasHelper) {
  const scenes = pageScene<typeof LargeGroupScenes>(
    () => canvas().page,
    '/tests/helpers/canvas/large-group/scene.ts'
  )
  return {
    showFrames: () => scenes.build('createFramesToGroup'),
    /** Groups everything on the page and leaves the group unselected for a snapshot. */
    async groupAll() {
      await canvas().pressKey('ControlOrMeta+a')
      await canvas().pressKey('ControlOrMeta+g')
      await canvas().pressKey('Escape')
      await waitForSettledScene(canvas().page)
    },
    /** Probe: the page's top-level layers, each with its type and its children's names. */
    layers() {
      return canvas().page.evaluate(() => {
        const store = window.openPencil?.getStore?.()
        if (!store) throw new Error('OpenPencil store not initialized')
        return store.graph.getChildren(store.state.currentPageId).map((node) => ({
          type: node.type,
          children: store.graph.getChildren(node.id).map((child) => child.name)
        }))
      })
    }
  }
}
