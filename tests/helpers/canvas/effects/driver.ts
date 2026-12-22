import type { Page } from '@playwright/test'

import type * as EffectScenes from '#tests/helpers/canvas/effects/scene'
import { pageScene, showView } from '#tests/helpers/canvas/page-scene'

const scenes = (page: () => Page) =>
  pageScene<typeof EffectScenes>(page, '/tests/helpers/canvas/effects/scene.ts')

/** Builds the blur effects scene on the open page and leaves it unselected for a snapshot. */
export function blurEffectsDriver(page: () => Page) {
  return {
    show: () => scenes(page).build('createBlurEffectsScene')
  }
}

/** Builds the background blur fills scene on the open page and leaves it unselected for a snapshot. */
export function backgroundBlurFillsDriver(page: () => Page) {
  return {
    show: () => scenes(page).build('createBackgroundBlurFillsScene')
  }
}

/** Builds the shadow silhouette scene on the open page and leaves it unselected for a snapshot. */
export function shadowSilhouetteDriver(page: () => Page) {
  return {
    show: () => scenes(page).build('createShadowSilhouetteScene')
  }
}

/** Builds the inner shadow spread scene on the open page and leaves it unselected for a snapshot. */
export function innerShadowSpreadDriver(page: () => Page) {
  return {
    // At the origin and zoom 1, so the snapshot's crop covers the layer as the scene places it.
    show: async () => {
      await scenes(page).build('createInnerShadowSpreadScene')
      await showView(page(), { zoom: 1, panX: 0, panY: 0 })
    }
  }
}

/** Builds the noise and texture scene on the open page and leaves it unselected for a snapshot. */
export function grainEffectsDriver(page: () => Page) {
  return {
    show: () => scenes(page).build('createGrainEffectsScene')
  }
}
