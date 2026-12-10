import type { Page } from '@playwright/test'

import { expect, test } from '#tests/e2e/fixtures'
import { CanvasHelper } from '#tests/helpers/canvas'

/** A Button set with a Type variant property and a Label text property, on the current page. */
async function createButtonSet(page: Page) {
  return page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not initialized')
    const pageId = store.state.currentPageId
    const set = store.graph.createNode('COMPONENT_SET', pageId, {
      name: 'Button',
      componentKey: 'button',
      width: 260,
      height: 60,
      componentPropertyDefinitions: [
        {
          id: 'prop:type',
          name: 'Type',
          type: 'VARIANT',
          defaultValue: 'Primary',
          variantOptions: ['Primary', 'Secondary']
        },
        { id: 'prop:label', name: 'Label', type: 'TEXT', defaultValue: 'Play' }
      ]
    })
    const variants = ['Primary', 'Secondary'].map((type, index) => {
      const variant = store.graph.createNode('COMPONENT', set.id, {
        name: `Type=${type}`,
        x: index * 120,
        width: 96 + index * 20,
        height: 40,
        componentPropertyValues: { Type: type }
      })
      store.graph.createNode('TEXT', variant.id, {
        name: 'Label',
        text: 'Play',
        width: 60,
        height: 20,
        componentPropertyReferences: [{ propertyId: 'prop:label', field: 'TEXT' }]
      })
      return variant
    })
    store.requestRender()
    return { setId: set.id, primaryId: variants[0].id, secondaryId: variants[1].id }
  })
}

async function selected(page: Page) {
  return page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not initialized')
    const id = [...store.state.selectedIds][0]
    const node = id ? store.graph.getNode(id) : undefined
    const component = node?.componentId ? store.graph.getNode(node.componentId) : undefined
    return node
      ? {
          type: node.type,
          componentId: node.componentId,
          componentName: component?.name ?? null,
          texts: store.graph
            .getChildren(node.id)
            .filter((child) => child.type === 'TEXT')
            .map((child) => child.text)
        }
      : null
  })
}

test('explore component starts from the instance and inserts what was tried', async ({ page }) => {
  const canvas = new CanvasHelper(page)
  await page.goto('/?test')
  await canvas.waitForInit()
  const ids = await createButtonSet(page)
  await page.evaluate((componentId) => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not initialized')
    const id = store.createInstanceFromComponent(componentId, 0, 200)
    if (id) store.select([id])
  }, ids.secondaryId)
  await canvas.waitForRender()

  await page.getByTestId('component-properties-explore').click()
  const browser = page.getByTestId('library-browser')
  await expect(browser.getByTestId('library-browser-name')).toHaveText('Button')
  await expect(browser.getByRole('combobox', { name: 'Type' })).toContainText('Secondary')

  const label = browser.getByTestId('library-browser-properties').getByRole('textbox')
  await label.fill('Shuffle')
  await label.press('Enter')
  await browser.getByTestId('library-browser-insert').click()
  await expect(browser).toBeHidden()

  const inserted = await selected(page)
  expect(inserted?.type).toBe('INSTANCE')
  expect(inserted?.componentId).toBe(ids.secondaryId)
  expect(inserted?.texts).toEqual(['Shuffle'])

  // One undo takes the whole insert back.
  await page.keyboard.press('ControlOrMeta+KeyZ')
  await expect.poll(() => selected(page)).not.toMatchObject({ texts: ['Shuffle'] })

  // The View menu opens it too, on this file's components.
  await page.getByRole('menuitem', { name: 'View' }).click()
  await page.getByRole('menuitem', { name: 'Components…' }).click()
  await expect(browser).toBeVisible()
  await expect(browser.getByTestId('library-browser-component')).toHaveCount(1)
  canvas.assertNoErrors()
})

test('browse library tries a component of a library this file does not use yet', async ({
  page
}) => {
  const canvas = new CanvasHelper(page)
  await page.goto('/?test')
  await canvas.waitForInit()
  await createButtonSet(page)

  await page.getByTestId('left-panel-assets-tab').click()
  await page.getByRole('button', { name: 'Manage libraries' }).click()
  await page.getByRole('button', { name: 'Publish library' }).click()
  const publish = page.getByRole('dialog').filter({ hasText: 'Publish library' })
  await publish.getByLabel('Library ID').fill('browser-e2e')
  await publish.getByLabel('Library name').fill('Browser E2E')
  await publish.getByRole('button', { name: 'Publish library' }).click()
  await expect(publish.getByLabel('Library ID')).toBeHidden()
  await page.keyboard.press('Escape')
  await page.keyboard.press('ControlOrMeta+KeyN')
  await expect.poll(() => page.evaluate(() => !!window.openPencil?.getStore?.())).toBe(true)

  await page.getByTestId('left-panel-assets-tab').click()
  await page.getByRole('button', { name: 'Manage libraries' }).click()
  const manager = page.getByTestId('asset-libraries-dialog')
  const row = manager.getByText('Browser E2E').locator('..').locator('..')
  await row.getByTestId('library-browse').click()

  const browser = page.getByTestId('library-browser')
  await expect(browser.getByTestId('library-browser-name')).toHaveText('Button')
  await expect(
    browser.getByTestId('library-browser-source').filter({ hasText: 'Browser E2E' })
  ).toHaveAttribute('aria-current', 'true')
  await browser.getByRole('combobox', { name: 'Type' }).click()
  await page.getByRole('option', { name: 'Secondary' }).click()
  await browser.getByTestId('library-browser-insert').click()
  await expect(browser).toBeHidden()

  const inserted = await selected(page)
  expect(inserted?.type).toBe('INSTANCE')
  expect(inserted?.componentName).toBe('Type=Secondary')
  const enabled = await page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not initialized')
    return [...store.graph.enabledLibraries.values()].map((binding) => binding.enabled)
  })
  expect(enabled).toEqual([true])
  canvas.assertNoErrors()
})
