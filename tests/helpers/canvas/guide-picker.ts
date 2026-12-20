import type { Page } from '@playwright/test'

import type * as CopiedGuides from './copied-guides/scene'
import { pageScene } from './page-scene'

export function makeTwinGuides(page: Page) {
  return pageScene<typeof CopiedGuides>(
    () => page,
    '/tests/helpers/canvas/copied-guides/scene.ts'
  ).build('twins')
}
