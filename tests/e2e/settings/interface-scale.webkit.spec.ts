import type { Page } from '@playwright/test'

import { expectDefined } from '@open-pencil/test-support/assert'

import { expect, test } from '#tests/e2e/fixtures'
import { CanvasHelper } from '#tests/helpers/canvas'
import { layerDriver } from '#tests/helpers/canvas/layers'
import { waitForCanvasToFitArea } from '#tests/helpers/canvas/page-scene'
import { getSelectedNode } from '#tests/helpers/store'

async function chooseScale(page: Page, scale: string) {
  await page.getByTestId('app-settings-trigger').click()
  const control = page.getByRole('combobox', {
    name: 'Interface size',
    exact: true
  })
  await control.click()
  await page.getByRole('option', { name: scale, exact: true }).click()
  await expect(control).toHaveText(scale)
  await page.getByTestId('app-settings-done').click()
  await expect(control).toBeHidden()
}

async function savedLayout(page: Page) {
  const state = await page.context().storageState()
  return (
    state.origins
      .find((entry) => entry.origin === new URL(page.url()).origin)
      // eslint-disable-next-line @open-pencil/runtime/no-direct-storage-access -- Playwright storage snapshot, not browser storage access.
      ?.localStorage.find((entry) => entry.name === 'open-pencil:editor-layout')?.value
  )
}

async function sidebarWidth(page: Page, side: 'left' | 'right') {
  const panel = page.locator(`[data-panel-id="${side === 'left' ? 'layers' : 'properties'}"]`)
  return panel.evaluate((element) => element.getBoundingClientRect().width)
}

for (const scale of ['110%', '150%']) {
  test(`automatic sidebar constraints at ${scale} do not become saved widths`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.goto('/?test')
    const canvas = new CanvasHelper(page)
    await canvas.waitForInit()
    const left = await sidebarWidth(page, 'left')
    const right = await sidebarWidth(page, 'right')
    await chooseScale(page, scale)
    await page.setViewportSize({ width: 900, height: 800 })
    const minimum = Math.min(900 * 0.35, (240 * Number.parseInt(scale, 10)) / 100)
    await expect.poll(() => sidebarWidth(page, 'left')).toBeGreaterThan(minimum - 1)
    await expect.poll(() => sidebarWidth(page, 'right')).toBeGreaterThan(minimum - 1)
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.reload()
    await canvas.waitForInit()
    await chooseScale(page, '100%')
    await expect.poll(() => sidebarWidth(page, 'left')).toBeCloseTo(left, 0)
    await expect.poll(() => sidebarWidth(page, 'right')).toBeCloseTo(right, 0)
    expect(await savedLayout(page)).toBeUndefined()
  })
}

test('a layout the stable release saved over this one wins over its record of resized sidebars', async ({
  page
}) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/?test')
  const canvas = new CanvasHelper(page)
  await canvas.waitForInit()
  const store = (layout: number[]) =>
    page.evaluate((layout) => {
      // eslint-disable-next-line @open-pencil/runtime/no-direct-storage-access -- seeds what a release saved.
      localStorage.setItem(
        'open-pencil:editor-sidebar-widths',
        JSON.stringify({ widths: [22, null], layout: [22, 58, 20] })
      )
      // eslint-disable-next-line @open-pencil/runtime/no-direct-storage-access -- seeds what a release saved.
      localStorage.setItem('open-pencil:editor-layout', JSON.stringify(layout))
    }, layout)
  const width = (percent: number) => (1280 * percent) / 100

  // As this release left it: the left as resized, the right following the default (16 rem).
  await store([22, 58, 20])
  await page.reload()
  await canvas.waitForInit()
  await expect.poll(() => sidebarWidth(page, 'left')).toBeCloseTo(width(22), 0)
  await expect.poll(() => sidebarWidth(page, 'right')).toBeCloseTo(256, 0)

  // The stable release resized the right sidebar since; it keeps only the whole layout.
  await store([22, 53, 25])
  await page.reload()
  await canvas.waitForInit()
  await expect.poll(() => sidebarWidth(page, 'right')).toBeCloseTo(width(25), 0)
})

for (const side of ['left', 'right'] as const) {
  for (const input of ['pointer', 'keyboard'] as const) {
    test(`${input} resizing the ${side} sidebar preserves the opposite preference`, async ({
      page
    }) => {
      await page.setViewportSize({ width: 1280, height: 800 })
      await page.goto('/?test')
      const canvas = new CanvasHelper(page)
      await canvas.waitForInit()
      const opposite = side === 'left' ? 'right' : 'left'
      const originalOpposite = await sidebarWidth(page, opposite)
      await chooseScale(page, '125%')
      const before = await sidebarWidth(page, side)
      const handle = page.getByTestId(`${side}-splitter-handle`)
      if (input === 'keyboard') {
        await handle.press(side === 'left' ? 'ArrowRight' : 'ArrowLeft')
      } else {
        await handle.hover()
        const box = await handle.boundingBox()
        if (!box) throw new Error('Sidebar resize handle is not visible')
        const x = box.x + box.width / 2
        const y = box.y + box.height / 2
        await page.mouse.move(x, y)
        await page.mouse.down()
        await page.mouse.move(x + (side === 'left' ? 40 : -40), y, { steps: 5 })
        await page.mouse.up()
      }
      await expect.poll(() => sidebarWidth(page, side)).toBeGreaterThan(before + 20)
      const resized = await sidebarWidth(page, side)
      const saved = await savedLayout(page)
      // Three numbers, the layout the stable release reads.
      expect(saved).toMatch(/^\[[\d.e-]+,[\d.e-]+,[\d.e-]+\]$/)
      await page.setViewportSize({ width: 900, height: 800 })
      await expect.poll(() => sidebarWidth(page, opposite)).toBeGreaterThan(299)
      await page.setViewportSize({ width: 1280, height: 800 })
      await chooseScale(page, '150%')
      await page.reload()
      await canvas.waitForInit()
      await chooseScale(page, '125%')
      await expect.poll(() => sidebarWidth(page, side)).toBeCloseTo(resized, 0)
      await chooseScale(page, '100%')
      await expect.poll(() => sidebarWidth(page, opposite)).toBeCloseTo(originalOpposite, 0)
      expect(await savedLayout(page)).toBe(saved)
    })
  }
}

/** The root font size every rem size in the interface follows. */
function rootFontSize(page: Page) {
  return page.evaluate(() => getComputedStyle(document.documentElement).fontSize)
}

test('interface size applies immediately and survives reload', async ({ page }) => {
  await page.goto('/?test')
  const canvas = new CanvasHelper(page)
  await canvas.waitForInit()
  await chooseScale(page, '125%')
  await expect(page.locator('html')).toHaveAttribute('data-interface-scale', '125')
  await expect.poll(() => rootFontSize(page)).toBe('20px')
  await page.reload()
  await canvas.waitForInit()
  await expect(page.locator('html')).toHaveAttribute('data-interface-scale', '125')
  await expect.poll(() => rootFontSize(page)).toBe('20px')
  await page.getByTestId('app-settings-trigger').click()
  await expect(page.getByRole('combobox', { name: 'Interface size', exact: true })).toHaveText(
    '125%'
  )
  await page.getByTestId('app-settings-done').click()
})

test('interface size can return to the default', async ({ page }) => {
  await page.goto('/?test')
  const canvas = new CanvasHelper(page)
  await canvas.waitForInit()
  await chooseScale(page, '125%')
  await chooseScale(page, '100%')
  await page.reload()
  await canvas.waitForInit()
  await expect(page.locator('html')).toHaveAttribute('data-interface-scale', '100')
  await expect.poll(() => rootFontSize(page)).toBe('16px')
})

for (const scale of ['110%', '125%', '150%']) {
  test(`interface size ${scale} preserves canvas geometry and pointer coordinates`, async ({
    page
  }) => {
    await page.goto('/?test')
    const canvas = new CanvasHelper(page)
    await canvas.waitForInit()
    await canvas.drawRect(100, 100, 160, 100)
    const before = await getSelectedNode(page)
    const shown = expectDefined(await canvas.canvas.boundingBox(), 'canvas bounds')
    await chooseScale(page, scale)
    expect(await getSelectedNode(page)).toEqual(before)
    await expect(
      page.getByTestId('properties-panel').getByRole('button', { name: '100%', exact: true })
    ).toBeVisible()
    // The larger panels move the canvas, which keeps the drawing where it was on screen: the drag
    // starts there, once the canvas has taken its new size.
    await waitForCanvasToFitArea(page)
    const moved = expectDefined(await canvas.canvas.boundingBox(), 'canvas bounds')
    const [dx, dy] = [shown.x - moved.x, shown.y - moved.y]
    await canvas.pressKey('v')
    await canvas.drag(180 + dx, 150 + dy, 220 + dx, 180 + dy)
    const after = await getSelectedNode(page)
    expect(after?.x).toBe((before?.x ?? 0) + 40)
    expect(after?.y).toBe((before?.y ?? 0) + 30)
    expect(after?.width).toBe(160)
    expect(after?.height).toBe(100)
    await canvas.undo()
    expect(await getSelectedNode(page)).toEqual(before)
    canvas.assertNoErrors()
  })
}

test('interface scaling preserves the scrolled layer and partial row offset', async ({ page }) => {
  await page.goto('/?test')
  const canvas = new CanvasHelper(page)
  await canvas.waitForInit()
  const layers = layerDriver(() => page)
  const ids = await layers.frameWithChildren('Pinned frame', 80)
  await layers.select([ids.children[40]])
  const scroller = page.getByTestId('layers-scroll')
  await scroller.evaluate((el) => {
    el.scrollTop = 728
  })
  const anchor = async () =>
    scroller.evaluate((el) => {
      const top = el.getBoundingClientRect().top
      const row = [...el.querySelectorAll('[role="treeitem"]')].find((item) => {
        const box = item.getBoundingClientRect()
        return box.top <= top && box.bottom > top
      })
      if (!row) throw new Error('No layer at the scroll anchor')
      const box = row.getBoundingClientRect()
      return { id: row.getAttribute('data-node-id'), fraction: (top - box.top) / box.height }
    })
  await expect.poll(async () => (await anchor()).id).not.toBeNull()
  const before = await anchor()
  for (const scale of ['150%', '125%', '100%']) {
    await chooseScale(page, scale)
    await expect.poll(async () => (await anchor()).id).toBe(before.id)
    await expect.poll(async () => (await anchor()).fraction).toBeCloseTo(before.fraction, 1)
    await expect(page.getByTestId('layers-sticky-row')).toBeVisible()
    expect((await getSelectedNode(page))?.id).toBe(ids.children[40])
  }
  canvas.assertNoErrors()
})

test('scaling down clamps the layer scroll position at the end of the list', async ({ page }) => {
  await page.goto('/?test')
  const canvas = new CanvasHelper(page)
  await canvas.waitForInit()
  const layers = layerDriver(() => page)
  const ids = await layers.frameWithChildren('Pinned frame', 80)
  await layers.select([ids.children[0]])
  await chooseScale(page, '150%')
  const scroller = page.getByTestId('layers-scroll')
  await scroller.evaluate((el) => {
    el.scrollTop = el.scrollHeight
  })
  await expect.poll(() => scroller.evaluate((el) => el.scrollTop)).toBeGreaterThan(1000)
  await chooseScale(page, '100%')
  await expect
    .poll(() => scroller.evaluate((el) => el.scrollHeight - el.clientHeight - el.scrollTop))
    .toBeLessThan(1)
  await expect.poll(() => scroller.evaluate((el) => el.scrollTop)).toBeGreaterThan(1000)
  canvas.assertNoErrors()
})

test('resizing the interface keeps virtualized selection, pinned rows and rename usable', async ({
  page
}) => {
  await page.goto('/?test')
  const canvas = new CanvasHelper(page)
  await canvas.waitForInit()
  const layers = layerDriver(() => page)
  const ids = await layers.frameWithChildren('Pinned frame', 60)
  await layers.select([ids.children[0]])
  for (const scale of ['150%', '125%']) {
    await chooseScale(page, scale)
    const scroller = page.getByTestId('layers-scroll')
    await scroller.evaluate((el) => {
      el.scrollTop = el.scrollHeight
    })
    const target = ids.children[30]
    await layers.select([target])
    const row = page.locator(`[data-node-id="${target}"]`).getByTestId('layers-item')
    const pinned = page.getByTestId('layers-sticky-row')
    await expect(row).toBeVisible()
    await expect(pinned).toBeVisible()
    const pinBox = await pinned.boundingBox()
    const rowBox = await row.boundingBox()
    expect(rowBox?.y ?? 0).toBeGreaterThanOrEqual((pinBox?.y ?? 0) + (pinBox?.height ?? 0) - 1)
    await pinned.dblclick()
    await expect(page.getByTestId('layers-item-input')).toBeFocused()
    await page.keyboard.press('Escape')
    await layers.select([ids.children[0]])
  }
  canvas.assertNoErrors()
})
