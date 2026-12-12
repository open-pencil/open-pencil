import type { Page } from '@playwright/test'

import { expect } from '#tests/e2e/fixtures'
import { saveToOriginFile } from '#tests/helpers/libraries/files'
import { getSelectedNode } from '#tests/helpers/store'

/** Adds a component named `name` to the page in view. */
export async function addComponent(page: Page, name: string): Promise<void> {
  await page.evaluate((componentName) => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not initialized')
    store.graph.createNode('COMPONENT', store.state.currentPageId, {
      name: componentName,
      componentKey: componentName.toLowerCase().replaceAll(' ', '-'),
      width: 80,
      height: 32
    })
  }, name)
}

/** Opens a new empty document in a tab of its own. */
export async function newDocument(page: Page): Promise<void> {
  const before = await activeDocumentName(page)
  await page.keyboard.press('ControlOrMeta+KeyN')
  await expect.poll(() => activeDocumentName(page)).not.toBe(before)
}

/** The name of the document in front. */
export function activeDocumentName(page: Page) {
  return page.evaluate(() => window.openPencil?.getStore?.().state.documentName ?? null)
}

/** Publishes the document, saved as `file`, as the library `libraryId` from Manage libraries. */
export async function publishLibraryFile(
  page: Page,
  file: string,
  libraryId: string,
  name: string
): Promise<void> {
  await saveToOriginFile(page, file)
  await page.getByTestId('left-panel-assets-tab').click()
  await page.getByRole('button', { name: 'Manage libraries' }).click()
  await page.getByRole('button', { name: 'Publish library' }).click()
  const publish = page.getByRole('dialog').filter({ hasText: 'Publish library' })
  await publish.getByLabel('Library ID').fill(libraryId)
  await publish.getByLabel('Library name').fill(name)
  await publish.getByRole('button', { name: 'Publish library' }).click()
  await expect(publish.getByLabel('Library ID')).toBeHidden()
  await page.keyboard.press('Escape')
}

/** Turns on the library named `name` in Manage libraries, leaving the dialog open. */
export async function enableLibrary(page: Page, name: string) {
  await page.getByTestId('left-panel-assets-tab').click()
  await page.getByRole('button', { name: 'Manage libraries' }).click()
  const manager = page.getByTestId('asset-libraries-dialog')
  const row = manager.getByText(name, { exact: true }).locator('..').locator('..')
  await row.getByRole('button', { name: 'Enable library' }).click()
  await expect(row.getByRole('button', { name: 'Disable library' })).toBeVisible()
  return { manager, row }
}

/** Where the document in front finds the library `libraryId`. */
export function libraryLocation(page: Page, libraryId: string) {
  return page.evaluate(
    (id) => window.openPencil?.getStore?.().graph.enabledLibraries.get(id)?.location ?? null,
    libraryId
  )
}

/** Runs Go to main component on the selection. */
export async function goToMainComponent(page: Page): Promise<void> {
  await page.evaluate(() => window.openPencil?.getStore?.().goToMainComponent())
}

/** The document in front and its selected layer, with whether that layer is a library's copy. */
export async function selectionInDocument(page: Page) {
  const selected = await getSelectedNode(page)
  const copy =
    selected &&
    (await page.evaluate(
      (id) => !!window.openPencil?.getStore?.().graph.getNode(id)?.librarySource,
      selected.id
    ))
  return {
    document: await activeDocumentName(page),
    selected: selected && { name: selected.name, type: selected.type, copy }
  }
}
