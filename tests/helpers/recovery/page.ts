import type { Page } from '@playwright/test'

import { CanvasHelper } from '#tests/helpers/canvas'

/** Setup: a new document holding a rectangle called `name`, with its recovery copy written. */
export async function writeRecoveryCopy(page: Page, name: string): Promise<void> {
  await page.goto('/?test')
  await new CanvasHelper(page).waitForInit()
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
