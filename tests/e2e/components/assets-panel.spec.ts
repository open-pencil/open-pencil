import type { Locator, Page } from '@playwright/test'

import { expectDefined } from '@open-pencil/test-support/assert'

import { expect, test } from '#tests/e2e/fixtures'
import { CanvasHelper } from '#tests/helpers/canvas'
import { pageScene } from '#tests/helpers/canvas/page-scene'
import type * as AssetScenes from '#tests/helpers/components/assets/scene'
import { serveProjectComponents } from '#tests/helpers/components/project-host'
import { documentLayerCount } from '#tests/helpers/libraries/browser/driver'

function assetScene(page: Page) {
  return pageScene<typeof AssetScenes>(() => page, '/tests/helpers/components/assets/scene.ts')
}

async function selectedNodeSnapshot(page: Page) {
  return page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not initialized')
    const selectedId = [...store.state.selectedIds][0]
    const selected = selectedId ? store.graph.getNode(selectedId) : null
    return selected
      ? {
          id: selected.id,
          type: selected.type,
          parentId: selected.parentId,
          componentId: selected.componentId,
          pageId: store.state.currentPageId,
          width: selected.width,
          childTexts: store.graph
            .getChildren(selected.id)
            .filter((child) => child.type === 'TEXT')
            .map((child) => child.text)
        }
      : null
  })
}

test('assets panel groups component sets and inserts the default variant', async ({ page }) => {
  const canvas = new CanvasHelper(page)
  await page.goto('/?test')
  await canvas.waitForInit()

  const ids = await page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not initialized')

    const pageNode = store.graph.getNode(store.state.currentPageId)
    if (!pageNode) throw new Error('Current page not found')

    const set = store.graph.createNode('COMPONENT_SET', pageNode.id, {
      name: 'Button',
      x: 80,
      y: 80,
      width: 260,
      height: 100,
      sourceLibraryKey: 'lk-test-library',
      symbolDescription: 'Reusable button component',
      symbolLinks: [{ uri: 'https://example.com/button', displayName: 'Button docs' }],
      componentPropertyDefinitions: [
        {
          id: 'prop:type',
          name: 'Type',
          type: 'VARIANT',
          defaultValue: 'Secondary',
          variantOptions: ['Primary', 'Secondary']
        }
      ]
    })
    const primary = store.graph.createNode('COMPONENT', set.id, {
      name: 'Type=Primary',
      x: 0,
      y: 0,
      width: 96,
      height: 40,
      componentPropertyValues: { Type: 'Primary' }
    })
    store.graph.createNode('TEXT', primary.id, {
      name: 'Label',
      text: 'Primary',
      width: 72,
      height: 20
    })
    const secondary = store.graph.createNode('COMPONENT', set.id, {
      name: 'Type=Secondary',
      x: 120,
      y: 0,
      width: 132,
      height: 40,
      componentPropertyValues: { Type: 'Secondary' }
    })
    store.graph.createNode('TEXT', secondary.id, {
      name: 'Label',
      text: 'Secondary',
      width: 96,
      height: 20
    })
    const duplicateSecondary = store.graph.createNode('COMPONENT', set.id, {
      name: 'Type=Secondary duplicate',
      x: 280,
      y: 0,
      width: 132,
      height: 40,
      componentPropertyValues: { Type: 'Secondary' }
    })
    const card = store.graph.createNode('COMPONENT', pageNode.id, {
      name: 'Card',
      x: 80,
      y: 240,
      width: 160,
      height: 100
    })
    store.requestRender()
    return {
      setId: set.id,
      primaryId: primary.id,
      secondaryId: secondary.id,
      duplicateSecondaryId: duplicateSecondary.id,
      cardId: card.id
    }
  })
  await canvas.waitForRender()

  await page.getByTestId('left-panel-assets-tab').click()
  await page.getByRole('button', { name: 'List view' }).click()

  const assetsPanel = page.getByTestId('assets-panel')
  const assetItems = page.getByTestId('asset-item')
  await expect(assetItems).toHaveCount(2)
  await expect(assetsPanel).toContainText('Button')
  await expect(assetsPanel).toContainText('Card')
  await expect(assetsPanel).not.toContainText('Type=Primary')
  await expect(assetsPanel).not.toContainText('Type=Secondary')
  const buttonAsset = page.locator(`[data-asset-id="${ids.setId}"]`)
  await expect(buttonAsset.getByTestId('asset-variant-summary')).toContainText('Type')
  await expect(buttonAsset.getByTestId('asset-library-badge')).toHaveAttribute('aria-label', /\S/)
  await expect(buttonAsset.getByTestId('asset-description')).toContainText(
    'Reusable button component'
  )
  await expect(buttonAsset.getByTestId('asset-docs')).toBeVisible()
  await expect(buttonAsset.getByTestId('asset-variant-conflict')).toContainText(
    'Duplicate variant values'
  )

  const sizeBefore = await documentLayerCount(page)

  await buttonAsset.click()
  const browser = page.getByTestId('library-browser')
  await expect(browser).toBeVisible()
  await expect(browser.getByTestId('library-browser-name')).toHaveText('Button')
  await expect(browser.getByTestId('library-browser-description')).toContainText(
    'Reusable button component'
  )
  await expect(browser.getByTestId('library-browser-docs')).toContainText('Button docs')
  await expect(browser.getByRole('img', { name: 'Button' })).toBeVisible()
  // The playground draws the component live, on its page's color.
  await expect(browser.getByTestId('library-browser-playground')).toHaveScreenshot(
    'library-browser-playground.png',
    { animations: 'disabled' }
  )

  // Two variants share Type=Secondary, so the variants stage lists every variant rather than lay
  // the set out by its property; a variant switches the playground to it.
  await browser.getByTestId('library-browser-stage').getByText('Variants').click()
  const variantCells = browser.getByTestId('library-browser-variant')
  await expect(variantCells).toHaveCount(3)
  // Every variant is drawn under its cell on one canvas.
  await expect(browser.getByTestId('library-browser-variants')).toHaveScreenshot(
    'library-browser-variants.png',
    { animations: 'disabled' }
  )
  await variantCells.nth(1).click()
  await expect(browser.getByRole('combobox', { name: 'Type' })).toContainText('Secondary')
  await browser.getByRole('combobox', { name: 'Type' }).click()
  await page.getByRole('option', { name: 'Primary' }).click()
  await expect(browser.getByRole('combobox', { name: 'Type' })).toContainText('Primary')
  await browser.getByRole('combobox', { name: 'Type' }).click()
  await page.getByRole('option', { name: 'Secondary' }).click()
  // Trying values happens on a private copy: the document is unchanged until Insert.
  expect(await documentLayerCount(page)).toBe(sizeBefore)

  await browser.getByTestId('library-browser-insert').click()
  await expect(browser).toBeHidden()
  const fromBrowser = await selectedNodeSnapshot(page)
  expect(fromBrowser?.type).toBe('INSTANCE')
  expect(fromBrowser?.componentId).toBe(ids.secondaryId)
  expect(fromBrowser?.childTexts).toEqual(['Secondary'])

  await page.getByTestId('assets-search').fill('card')
  await expect(assetItems).toHaveCount(1)
  await expect(assetsPanel).toContainText('Card')
  await page.locator(`[data-asset-id="${ids.cardId}"]`).getByTestId('asset-insert').click()
  await canvas.waitForRender()

  const cardInstance = await selectedNodeSnapshot(page)
  expect(cardInstance?.type).toBe('INSTANCE')
  expect(cardInstance?.componentId).toBe(ids.cardId)

  await page.getByTestId('assets-search').fill('missing asset')
  await expect(page.getByTestId('assets-empty')).toBeVisible()
  await expect(assetItems).toHaveCount(0)

  await page.getByTestId('assets-search').fill('button')
  await expect(assetItems).toHaveCount(1)
  await page.locator(`[data-asset-id="${ids.setId}"]`).getByTestId('asset-insert').click()
  await canvas.waitForRender()

  const inserted = await selectedNodeSnapshot(page)

  expect(inserted?.type).toBe('INSTANCE')
  // The spatially first variant is the documented default, regardless of property defaults.
  expect(inserted?.componentId).toBe(ids.primaryId)
  expect(inserted?.parentId).toBe(inserted?.pageId)
  expect(inserted?.width).toBe(96)
  expect(inserted?.childTexts).toEqual(['Primary'])

  const variantSection = page.getByRole('region', { name: 'Variants' })
  await expect(variantSection).toBeVisible()

  await variantSection.getByRole('combobox', { name: 'Type' }).click()
  await page.getByRole('option', { name: 'Secondary' }).click()

  expectDefined(inserted?.id, 'inserted instance id')
  const switched = await selectedNodeSnapshot(page)
  expect(switched?.componentId).toBe(ids.secondaryId)
  expect(switched?.width).toBe(132)
  expect(switched?.childTexts).toEqual(['Secondary'])

  canvas.assertNoErrors()
})

test('assets panel supports Figma-style views, component actions, and canvas drag', async ({
  page
}) => {
  const canvas = new CanvasHelper(page)
  await page.goto('/?test')
  await canvas.waitForInit()

  const setup = await page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not initialized')
    store.state.panX = 0
    store.state.panY = 0
    store.state.zoom = 1
    const currentPage = store.graph.getNode(store.state.currentPageId)
    if (!currentPage) throw new Error('Current page not found')
    const secondPage = store.graph.addPage('Components')
    const component = store.graph.createNode('COMPONENT', secondPage.id, {
      name: 'Toolbar button',
      x: 100,
      y: 120,
      width: 96,
      height: 40
    })
    store.requestRender()
    return { currentPageId: currentPage.id, secondPageId: secondPage.id, componentId: component.id }
  })
  await canvas.waitForRender()

  await page.getByTestId('left-panel-assets-tab').click()
  const asset = page.locator(`[data-asset-id="${setup.componentId}"]`)
  await expect(
    page.getByTestId('assets-panel').getByRole('heading', { name: 'Components' })
  ).toBeVisible()
  await expect(asset.locator('[data-slot="asset-thumbnail"]')).toHaveClass(/size-24/)

  await page.getByRole('button', { name: 'List view' }).click()
  await expect(asset.locator('[data-slot="asset-thumbnail"]')).toHaveClass(/size-10/)

  await asset.click({ button: 'right' })
  await page.getByTestId('asset-context-go-to-main').click()
  await expect
    .poll(() =>
      page.evaluate(() => {
        const store = window.openPencil?.getStore?.()
        if (!store) throw new Error('OpenPencil store not initialized')
        return {
          pageId: store.state.currentPageId,
          selectedId: [...store.state.selectedIds][0]
        }
      })
    )
    .toEqual({ pageId: setup.secondPageId, selectedId: setup.componentId })

  await page.getByTestId('left-panel-assets-tab').click()
  const canvasBox = expectDefined(await canvas.canvas.boundingBox(), 'canvas bounds')
  await page
    .locator(`[data-asset-id="${setup.componentId}"]`)
    .dragTo(canvas.canvas, { targetPosition: { x: canvasBox.width / 2, y: canvasBox.height / 2 } })
  await canvas.waitForRender()

  const inserted = await selectedNodeSnapshot(page)
  expect(inserted?.type).toBe('INSTANCE')
  expect(inserted?.componentId).toBe(setup.componentId)
  canvas.assertNoErrors()
})

test('assets insertion accounts for entered container coordinates', async ({ page }) => {
  const canvas = new CanvasHelper(page)
  await page.goto('/?test')
  await canvas.waitForInit()

  const setup = await page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not initialized')
    store.state.panX = 0
    store.state.panY = 0
    store.state.zoom = 1
    const pageNode = store.graph.getNode(store.state.currentPageId)
    if (!pageNode) throw new Error('Current page not found')
    const frame = store.graph.createNode('FRAME', pageNode.id, {
      name: 'Target Frame',
      x: 200,
      y: 150,
      width: 300,
      height: 240
    })
    const component = store.graph.createNode('COMPONENT', pageNode.id, {
      name: 'Panel Card',
      x: 40,
      y: 40,
      width: 120,
      height: 60
    })
    store.state.enteredContainerId = frame.id
    store.requestRender()
    return { frameId: frame.id, componentId: component.id }
  })
  await canvas.waitForRender()

  await page.getByTestId('left-panel-assets-tab').click()
  await page.getByRole('button', { name: 'List view' }).click()
  await page.locator(`[data-asset-id="${setup.componentId}"]`).getByTestId('asset-insert').click()
  await canvas.waitForRender()

  const inserted = await page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not initialized')
    const selectedId = [...store.state.selectedIds][0]
    const selected = selectedId ? store.graph.getNode(selectedId) : null
    if (!selected) return null
    const abs = store.graph.getAbsolutePosition(selected.id)
    const center = store.screenToCanvas(
      ...(Object.values(store.viewportCanvasCenter()) as [number, number])
    )
    return {
      parentId: selected.parentId,
      centerX: abs.x + selected.width / 2,
      centerY: abs.y + selected.height / 2,
      expectedCenterX: center.x,
      expectedCenterY: center.y
    }
  })

  expect(inserted?.parentId).toBe(setup.frameId)
  expect(inserted?.centerX).toBeCloseTo(inserted?.expectedCenterX ?? 0, 1)
  expect(inserted?.centerY).toBeCloseTo(inserted?.expectedCenterY ?? 0, 1)
  canvas.assertNoErrors()
})

/** How many mounted rows hold something that leaves no room before the row under it. */
function crowdedRows(panel: Locator) {
  return panel.locator('[data-slot="asset-row"]').evaluateAll(
    (rows) =>
      rows.filter((row) => {
        const { bottom } = row.getBoundingClientRect()
        return [...row.children].some((child) => child.getBoundingClientRect().bottom >= bottom)
      }).length
  )
}

test('large asset collections mount only nearby rows in both views', async ({ page }) => {
  const canvas = new CanvasHelper(page)
  await page.goto('/?test')
  await canvas.waitForInit()
  const count = 201
  await assetScene(page).build('createAssetCollection', count)
  await page.getByTestId('left-panel-assets-tab').click()
  const panel = page.getByTestId('assets-panel')
  const viewport = panel.locator('[data-slot="asset-scroll"]')
  const items = panel.getByTestId('asset-item')
  const first = panel.getByText('Asset 000', { exact: true })
  const last = panel.getByText('Asset 200', { exact: true })
  for (const view of ['Grid view', 'List view']) {
    await panel.getByRole('button', { name: view }).click()
    await expect(first).toBeInViewport()
    await expect(last).toHaveCount(0)
    expect(await items.count()).toBeLessThan(count / 2)
    expect(await crowdedRows(panel)).toBe(0)
    await viewport.evaluate((el) => el.scrollTo(0, el.scrollHeight))
    await expect(last).toBeInViewport()
    await expect(first).toHaveCount(0)
    expect(await items.count()).toBeLessThan(count / 2)
  }
  await panel.getByTestId('assets-search').fill('Asset 000')
  await expect(first).toBeInViewport()
  await expect(items).toHaveCount(1)
  await page.getByTestId('left-panel-layers-tab').click()
  await expect(panel).toHaveCount(0)
  canvas.assertNoErrors()
})

test('a jump from tall asset rows to short ones shows the rows it lands on', async ({ page }) => {
  // Tall enough that the rows a viewport of asset rows holds fall short among page names.
  await page.setViewportSize({ width: 1280, height: 2400 })
  const canvas = new CanvasHelper(page)
  await page.goto('/?test')
  await canvas.waitForInit()
  await assetScene(page).build('createAssetPages', 100, 30)
  await page.getByTestId('left-panel-assets-tab').click()
  const panel = page.getByTestId('assets-panel')
  await expect(panel.getByText('Asset 000', { exact: true })).toBeInViewport()
  await panel
    .locator('[data-slot="asset-scroll"]')
    .evaluate((el) => el.scrollTo(0, el.scrollHeight))
  await expect(panel.getByText('Single 029', { exact: true })).toBeInViewport()
  canvas.assertNoErrors()
})

test('project components scroll in one list with the assets under them', async ({ page }) => {
  const single = Array.from({ length: 40 }, (_, index) => {
    const filename = `Part${String(index).padStart(2, '0')}.vue`
    return { module: `/src/parts/${filename}`, framework: 'vue' as const, filename }
  })
  const kit = ['Alpha', 'Beta'].map((name) => ({
    module: '/src/kit.tsx',
    export: name,
    framework: 'react' as const,
    filename: 'kit.tsx'
  }))
  await serveProjectComponents(page, [...single, ...kit])
  const canvas = new CanvasHelper(page)
  await page.goto('/?test')
  await canvas.waitForInit()
  await assetScene(page).build('createAssetCollection', 201)
  await page.getByTestId('left-panel-assets-tab').click()
  const panel = page.getByTestId('assets-panel')
  const viewport = panel.locator('[data-slot="asset-scroll"]')
  const firstPart = panel.getByRole('button', { name: 'Part00' })
  const lastAsset = panel.getByText('Asset 200', { exact: true })

  await expect(firstPart).toBeInViewport()
  expect(await crowdedRows(panel)).toBe(0)

  const alpha = panel.getByRole('button', { name: 'Alpha' })
  await expect(alpha).toHaveCount(0)
  await panel.getByTestId('asset-project-module').click()
  await expect(alpha).toBeInViewport()
  expect(await crowdedRows(panel)).toBe(0)

  await firstPart.hover()
  await panel.getByRole('checkbox', { name: 'Select Part00' }).click()
  const place = panel.getByTestId('assets-place-selected')
  await expect(place).toBeVisible()

  await viewport.evaluate((el) => el.scrollTo(0, el.scrollHeight))
  await expect(lastAsset).toBeInViewport()
  await expect(firstPart).toHaveCount(0)
  await expect(place).toBeInViewport()
  canvas.assertNoErrors()
})

test('demo exposes component set assets', async ({ page }) => {
  const canvas = new CanvasHelper(page)
  await page.goto('/demo')
  await canvas.waitForInit()

  await page.getByTestId('left-panel-assets-tab').click()
  await page.getByRole('button', { name: 'List view' }).click()
  const assetsPanel = page.getByTestId('assets-panel')

  // Each component set lists once, with its variant count, and its variants have no rows of
  // their own.
  const rows = assetsPanel.getByTestId('asset-item')
  await expect(rows.first()).toBeVisible()
  const ids = await rows.evaluateAll((elements) =>
    elements.map((element) => element.getAttribute('data-asset-id') ?? '')
  )
  const listed = await page.evaluate((ids) => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not initialized')
    return ids.map((id) => {
      const node = store.graph.getNode(id)
      const parent = node?.parentId ? store.graph.getNode(node.parentId) : undefined
      return {
        id,
        type: node?.type,
        inSet: parent?.type === 'COMPONENT_SET',
        variants: node?.type === 'COMPONENT_SET' ? node.childIds.length : 0,
        // The summary names the set's variant properties, so a set without any has none.
        summarized:
          node?.type === 'COMPONENT_SET' &&
          node.componentPropertyDefinitions.some((definition) => definition.type === 'VARIANT')
      }
    })
  }, ids)
  const sets = listed.filter((asset) => asset.type === 'COMPONENT_SET')
  expect(sets.length).toBeGreaterThan(0)
  expect(listed.filter((asset) => asset.inSet)).toEqual([])
  for (const set of sets) {
    const summary = rows
      .and(page.locator(`[data-asset-id="${set.id}"]`))
      .getByTestId('asset-variant-summary')
    if (set.summarized) await expect(summary).toContainText(`${set.variants} variants`)
    else await expect(summary).toHaveCount(0)
  }
  expect(sets.some((set) => set.summarized)).toBe(true)

  canvas.assertNoErrors()
})
