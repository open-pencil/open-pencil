import type { Page } from '@playwright/test'

import type * as JunctionMitersScenes from '#tests/helpers/canvas/junction-miters/scene'
import { pageScene, showView, waitForSettledScene } from '#tests/helpers/canvas/page-scene'

export function junctionMitersDriver(page: () => Page) {
  const scenes = pageScene<typeof JunctionMitersScenes>(
    page,
    '/tests/helpers/canvas/junction-miters/scene.ts'
  )
  return {
    async show() {
      const layers = await scenes.build('createJunctionMitersScene')
      await showView(page(), { zoom: 1, panX: 0, panY: 0 })
      await waitForSettledScene(page())
      return layers
    }
  }
}
