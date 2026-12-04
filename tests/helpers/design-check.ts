import type { Page } from '@playwright/test'

import type * as ApplyModule from '@/app/settings/preferences/apply'

import { pageModule } from '#tests/helpers/runner/browser/handle'

/**
 * Turns the design-issue markers on or off through the same preference View → Design issues sets.
 * A fresh profile starts with them off, so specs that draw markers or Code tab underlines turn them
 * on first.
 */
export async function setDesignIssuesOnCanvas(page: Page, show: boolean) {
  const applyModule = await pageModule<typeof ApplyModule>(
    page,
    '/src/app/settings/preferences/apply.ts'
  )
  await applyModule.evaluate(async ({ setDesignIssuesOnCanvas }, enabled) => {
    setDesignIssuesOnCanvas(enabled)
  }, show)
}
