import type { Page } from '@playwright/test'

import type * as Fonts from '@/app/editor/fonts'

import { pageModule } from '#tests/helpers/runner/browser/handle'

/**
 * Loads a face in the app on `page` without laying out any text, so text a spec creates next is
 * measured in it at once, as on a machine that finished loading it during startup.
 */
export async function loadPageFont(page: Page, family: string, style = 'Regular') {
  const fonts = await pageModule<typeof Fonts>(page, '/src/app/editor/fonts/index.ts')
  const loaded = await fonts.evaluate(
    async ({ loadFont }, face) => (await loadFont(face.family, face.style)) !== null,
    { family, style }
  )
  if (!loaded) throw new Error(`${family} ${style} did not load`)
}
