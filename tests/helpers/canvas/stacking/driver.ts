import type { Page } from '@playwright/test'

import { pageScene } from '#tests/helpers/canvas/page-scene'
import type * as StackingScenes from '#tests/helpers/canvas/stacking/scene'

/** Builds the stacking scene on the open page and leaves it unselected for a snapshot. */
export function stackingSceneDriver(page: () => Page) {
  const scenes = pageScene<typeof StackingScenes>(page, '/tests/helpers/canvas/stacking/scene.ts')
  return {
    show: () => scenes.build('createStackingScene')
  }
}
