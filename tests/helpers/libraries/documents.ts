import type { Page } from '@playwright/test'

import { worldToScreen } from '@open-pencil/core/geometry'
import type { Color, Vector } from '@open-pencil/scene-graph/primitives'

import { expect } from '#tests/e2e/fixtures'
import { saveToOriginFile } from '#tests/helpers/libraries/files'
import { getSelectedNode } from '#tests/helpers/store'

/** Adds a component named `name` to the page in view, painted `fill` where given. */
export async function addComponent(page: Page, name: string, fill?: Color): Promise<void> {
  await page.evaluate(
    ({ componentName, color }) => {
      const store = window.openPencil?.getStore?.()
      if (!store) throw new Error('OpenPencil store not initialized')
      store.graph.createNode('COMPONENT', store.state.currentPageId, {
        name: componentName,
        componentKey: componentName.toLowerCase().replaceAll(' ', '-'),
        width: 80,
        height: 32,
        fills: color ? [{ type: 'SOLID', color, opacity: 1, visible: true }] : []
      })
    },
    { componentName: name, color: fill }
  )
}

/** Where the middle of the layer `id` is on the canvas, in CSS pixels from its corner. */
export async function layerCentre(page: Page, id: string): Promise<Vector> {
  const { centre, view } = await page.evaluate((layerId) => {
    const store = window.openPencil?.getStore?.()
    const node = store?.graph.getNode(layerId)
    if (!store || !node) throw new Error(`No layer ${layerId}`)
    const at = store.graph.getAbsolutePosition(node.id)
    const { zoom, panX, panY } = store.state
    return {
      centre: { x: at.x + node.width / 2, y: at.y + node.height / 2 },
      view: { zoom, panX, panY }
    }
  }, id)
  return worldToScreen(view, centre)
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

/** Presses Go to main component in the selected instance's panel. */
export async function goToMainComponent(page: Page): Promise<void> {
  await page.getByTestId('instance-go-to-main').click()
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
