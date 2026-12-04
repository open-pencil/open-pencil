import type { Page } from '@playwright/test'

import type * as OfficialTour from '@/app/cloud/community/tour'
import type * as DemoDocument from '@/app/demo/document'

export async function waitForDemo(page: Page) {
  await page.waitForFunction(() => {
    const store = window.openPencil?.getStore?.()
    return (
      store?.graph.getNode(store.state.currentPageId)?.name === 'Tour' &&
      store.state.preparation === null
    )
  })
}

/** The tour's bytes, as the app on `page` fetches it from the official Cloud gallery. */
export async function fetchTour(page: Page): Promise<number[]> {
  return page.evaluate(async () => {
    const modulePath = '/src/app/cloud/community/tour.ts'
    const { fetchOfficialTour }: typeof OfficialTour =
      await window.__openPencilTestImport(modulePath)
    const bytes = await fetchOfficialTour()
    if (!bytes) throw new Error('The Cloud gallery names no tour')
    return Array.from(bytes)
  })
}

/**
 * Opens `tour`, the bytes the `tour` fixture fetched, the way `/demo` opens the gallery's tour.
 * Load the page with `?test`, so the app does not fetch the tour again itself.
 */
export async function openTour(page: Page, tour: readonly number[]) {
  await page.evaluate(async (bytes) => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not initialized')
    const modulePath = '/src/app/demo/document.ts'
    const { openDemoDocument }: typeof DemoDocument =
      await window.__openPencilTestImport(modulePath)
    const opened = await openDemoDocument(store, () => Promise.resolve(Uint8Array.from(bytes)))
    if (!opened) throw new Error('The tour did not open')
  }, tour)
  await waitForDemo(page)
}
