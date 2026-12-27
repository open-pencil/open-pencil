import type { Page } from '@playwright/test'

import { expect, test } from '#tests/e2e/fixtures'
import { CanvasHelper } from '#tests/helpers/canvas'
import { openTour } from '#tests/helpers/demo'

async function dragSlider(page: Page, canvas: CanvasHelper, testId: string, ratio: number) {
  const slider = page.getByTestId(testId).getByRole('slider')
  const box = await slider.boundingBox()
  if (!box) throw new Error(`Missing slider: ${testId}`)
  const y = box.y + box.height / 2
  await page.mouse.move(box.x + 2, y)
  await page.mouse.down()
  await page.mouse.move(box.x + Math.max(2, Math.min(box.width - 2, box.width * ratio)), y, {
    steps: 8
  })
  await page.mouse.up()
  await canvas.waitForRender()
}

async function selectDemoCard(page: Page, canvas: CanvasHelper, tour: readonly number[]) {
  await page.goto('/demo?test')
  await canvas.waitForInit()
  await openTour(page, tour)

  await page.evaluate(async () => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not initialized')
    const nodes = Array.from(store.graph.nodes.values())
    // The Lint chapter's button keeps a hard-coded fill on purpose, for the rules to find.
    const card = nodes.find((node) => node.name === 'Frame 3' && node.type === 'FRAME')
    let owner = card
    while (owner && owner.type !== 'CANVAS') {
      owner = owner.parentId ? store.graph.getNode(owner.parentId) : undefined
    }
    if (owner && owner.id !== store.state.currentPageId) await store.switchPage(owner.id)
    if (!card)
      throw new Error(
        `Card not found. Available: ${nodes
          .slice(0, 20)
          .map((n) => `${n.name}:${n.type}`)
          .join(', ')}`
      )
    store.select([card.id])
  })
  await canvas.waitForRender()

  const designPanel = page.getByTestId('design-panel-single')
  await expect(designPanel).toBeVisible()
  await expect(designPanel.getByRole('heading', { name: 'Frame 3' })).toBeVisible()
}

async function getSelectedFill(page: Page) {
  return page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not initialized')
    const id = [...store.state.selectedIds][0]
    const node = store.graph.getNode(id)
    return node
      ? {
          id: node.id,
          name: node.name,
          type: node.type,
          fill: node.fills?.[0] ?? null
        }
      : null
  })
}

async function getSelectedFillOrThrow(page: Page) {
  const selectedFill = await getSelectedFill(page)
  if (!selectedFill?.fill?.color) throw new Error('Selected node has no color fill')
  return selectedFill
}

function expectFillColorChanged(
  before: Awaited<ReturnType<typeof getSelectedFillOrThrow>>,
  after: Awaited<ReturnType<typeof getSelectedFillOrThrow>>
) {
  expect([
    before.fill.color.r !== after.fill.color.r,
    before.fill.color.g !== after.fill.color.g,
    before.fill.color.b !== after.fill.color.b
  ]).toContain(true)
}

test('demo card fill changes through color picker', async ({ page, tour }) => {
  const canvas = new CanvasHelper(page)
  await selectDemoCard(page, canvas, tour)

  const before = await getSelectedFillOrThrow(page)

  await page.getByTestId('fill-picker-swatch').first().click()
  await expect(page.getByTestId('fill-picker-tab-solid')).toBeVisible()

  await dragSlider(page, canvas, 'color-slider-hue', 0.7)

  const after = await getSelectedFillOrThrow(page)

  expectFillColorChanged(before, after)
})

test('demo card fill changes from hsb saturation and brightness sliders', async ({
  page,
  tour
}) => {
  test.setTimeout(30_000)
  const canvas = new CanvasHelper(page)
  await selectDemoCard(page, canvas, tour)

  await page.getByTestId('fill-picker-swatch').first().click()
  await expect(page.getByTestId('fill-picker-tab-solid')).toBeVisible()
  await canvas.waitForRender()
  await page.getByTestId('color-format-select').click()
  await page.getByRole('option', { name: 'HSB', exact: true }).click()
  await canvas.waitForRender()

  const beforeS = await getSelectedFillOrThrow(page)
  await dragSlider(page, canvas, 'color-slider-hsb-s', 0.5)
  const afterS = await getSelectedFillOrThrow(page)

  expectFillColorChanged(beforeS, afterS)

  const beforeB = await getSelectedFillOrThrow(page)
  await dragSlider(page, canvas, 'color-slider-hsb-b', 0.25)
  const afterB = await getSelectedFillOrThrow(page)

  expectFillColorChanged(beforeB, afterB)
})
