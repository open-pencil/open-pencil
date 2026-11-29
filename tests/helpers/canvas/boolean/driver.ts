import type { Page } from '@playwright/test'

import type * as BooleanScenes from '#tests/helpers/canvas/boolean/scene'
import { pageScene } from '#tests/helpers/canvas/page-scene'

function booleanScenes(page: () => Page) {
  return pageScene<typeof BooleanScenes>(page, '/tests/helpers/canvas/boolean/scene.ts')
}

export function booleanStrokeAlignmentDriver(page: () => Page) {
  const scenes = booleanScenes(page)
  return {
    show: () => scenes.build('createBooleanStrokeAlignmentScene')
  }
}

export function booleanImageOperandDriver(page: () => Page) {
  const scenes = booleanScenes(page)
  return {
    show: () => scenes.build('createBooleanImageOperandScene')
  }
}
