import type { Page } from '@playwright/test'

import { openEditor } from '#tests/e2e/fixtures'

/** Setup: a new document holding a rectangle called `name`, with its recovery copy written. */
export async function writeRecoveryCopy(page: Page, name: string): Promise<void> {
  await openEditor(page)
  await page.evaluate(async (rectangle) => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not initialized')
    const id = store.createShape('RECTANGLE', 120, 120, 240, 140)
    store.updateNode(id, { name: rectangle })
    await store.persistRecoveryNow()
  }, name)
}

/** The cards of the copies Home lists under Unsaved work. */
export function recoveryCards(page: Page) {
  return page.getByTestId('home-recovery').locator('[data-slot="document-entry"]')
}
