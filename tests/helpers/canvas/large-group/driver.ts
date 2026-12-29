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
      await canvas().selectAll()
      await canvas().pressKey('Meta+g')
      await canvas().pressKey('Escape')
      await waitForSettledScene(canvas().page)
    }
  }
}
