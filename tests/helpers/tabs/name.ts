import type { Page } from '@playwright/test'

/** Names the open document, as saving it under that name would. */
export async function nameDocument(page: Page, name: string): Promise<void> {
  await page.evaluate((documentName) => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('No document is open')
    store.state.documentName = documentName
  }, name)
}
