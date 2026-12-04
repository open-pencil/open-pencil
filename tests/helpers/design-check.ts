import type { Page } from '@playwright/test'

import type * as ApplyModule from '@/app/settings/preferences/apply'

/**
 * Turns the design-issue markers on or off through the same preference View → Design issues sets.
 * A fresh profile starts with them off, so specs that draw markers or Code tab underlines turn them
 * on first.
 */
export async function setDesignIssuesOnCanvas(page: Page, show: boolean) {
  await page.evaluate(async (enabled) => {
    const preferencesModule = '/src/app/settings/preferences/apply.ts'
    const { setDesignIssuesOnCanvas } =
      await window.__openPencilTestImport<typeof ApplyModule>(preferencesModule)
    setDesignIssuesOnCanvas(enabled)
  }, show)
}
