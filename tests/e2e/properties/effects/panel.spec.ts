import type { Vector } from '@open-pencil/scene-graph/primitives'

import type * as ThemeModule from '@/app/shell/theme'

import { expect, test } from '#tests/e2e/fixtures'
import { CanvasHelper } from '#tests/helpers/canvas'
import { effectDriver } from '#tests/helpers/properties/effect-driver'
import { pageModule } from '#tests/helpers/runner/browser/handle'

for (const theme of ['light', 'dark'] as const) {
  test(`inline effect settings in ${theme}`, async ({ page }) => {
    await page.goto('/?test')
    await new CanvasHelper(page).waitForInit()
    const themeModule = await pageModule<typeof ThemeModule>(page, '/src/app/shell/theme/index.ts')
    const id = await themeModule.evaluate(async (module, mode) => {
      module.useAppTheme().setTheme(mode)
      const editor = window.openPencil?.getStore?.()
      if (!editor) throw new Error('Editor unavailable')
      const id = editor.createShape('RECTANGLE', 100, 100, 180, 120)
      editor.updateNode(id, {
        effects: [
          {
            type: 'DROP_SHADOW',
            color: { r: 0, g: 0, b: 0, a: 0.25 },
            offset: { x: 0, y: 4 },
            radius: 12,
            spread: 0,
            visible: true
          }
        ]
      })
      editor.select([id])
      return id
    }, theme)
    const section = page.getByRole('region', { name: 'Effects', exact: true })
    await section.getByRole('button', { name: 'Expand effect settings' }).click()
    if (theme === 'light') await expect(section).toHaveScreenshot('inline-shadow-light.png')
    const radius = section.getByRole('spinbutton', { name: 'Blur', exact: true })
    await radius.focus()
    await radius.fill('20')
    await radius.press('Enter')
    await expect
      .poll(() =>
        page.evaluate(
          (id) => window.openPencil?.getStore?.().graph.getNode(id)?.effects[0].radius,
          id
        )
      )
      .toBe(20)
    await section.getByRole('heading', { name: 'Effects' }).click()
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+z' : 'Control+z')
    await expect
      .poll(() =>
        page.evaluate(
          (id) => window.openPencil?.getStore?.().graph.getNode(id)?.effects[0].radius,
          id
        )
      )
      .toBe(12)
    await section.getByRole('combobox', { name: 'Effects', exact: true }).click()
    await page.getByRole('option', { name: 'Layer blur', exact: true }).click()
    await expect(section.getByRole('spinbutton', { name: 'Blur', exact: true })).toBeVisible()
    await section.getByRole('button', { name: 'Remove effect' }).click()
    await expect
      .poll(() =>
        page.evaluate((id) => window.openPencil?.getStore?.().graph.getNode(id)?.effects, id)
      )
      .toEqual([])
    await expect(section.locator('[data-slot="effect-settings"]')).toHaveCount(0)
  })
}

test('bind a shadow’s blur and colour to variables, and detach by typing', async ({ page }) => {
  await page.goto('/?test')
  await new CanvasHelper(page).waitForInit()
  const id = await page.evaluate(() => {
    const editor = window.openPencil?.getStore?.()
    if (!editor) throw new Error('Editor unavailable')
    const id = editor.createShape('RECTANGLE', 100, 100, 180, 120)
    editor.updateNode(id, {
      effects: [
        {
          type: 'DROP_SHADOW',
          color: { r: 0, g: 0, b: 0, a: 0.25 },
          offset: { x: 0, y: 4 },
          radius: 12,
          spread: 0,
          visible: true
        }
      ]
    })
    editor.select([id])
    return id
  })
  const node = () =>
    page.evaluate((id) => {
      const layer = window.openPencil?.getStore?.().graph.getNode(id)
      return { bindings: layer?.boundVariables, radius: layer?.effects[0].radius }
    }, id)
  const section = page.getByRole('region', { name: 'Effects', exact: true })
  await section.getByRole('button', { name: 'Expand effect settings' }).click()

  const blur = section.locator('[data-property="effects/0/radius"]')
  await blur.getByRole('button', { name: 'Apply variable' }).click()
  await page.getByRole('button', { name: 'Create number variable from 12', exact: true }).click()
  await page.getByPlaceholder('Variable name').fill('Shadow/Blur')
  await page.getByRole('button', { name: 'Create', exact: true }).click()
  await expect(blur).toHaveAttribute('data-bound')
  await expect
    .poll(async () => (await node()).bindings)
    .toEqual({ 'effects/0/radius': expect.any(String) })

  const colour = section.locator('[data-property="effect-color"]')
  await expect(colour.getByRole('spinbutton', { name: 'Opacity' })).toBeVisible()
  await colour.getByRole('button', { name: 'Apply variable' }).click()
  await page
    .getByRole('button', { name: 'Create color variable from #000000', exact: true })
    .click()
  await page.getByPlaceholder('Variable name').fill('Shadow/Color')
  await page.getByRole('button', { name: 'Create', exact: true }).click()
  await expect(colour).toContainText('Shadow/Color')
  // A bound colour takes its opacity from the variable.
  await expect(colour.getByRole('spinbutton', { name: 'Opacity' })).toHaveCount(0)
  await expect
    .poll(async () => Object.keys((await node()).bindings ?? {}).sort())
    .toEqual(['effects/0/color', 'effects/0/radius'])

  const radius = section.getByRole('spinbutton', { name: 'Blur', exact: true })
  await radius.focus()
  const input = blur.locator('input')
  await input.fill('24')
  await input.press('Enter')
  await expect
    .poll(node)
    .toEqual({ bindings: { 'effects/0/color': expect.any(String) }, radius: 24 })
  await expect(blur).not.toHaveAttribute('data-bound')
})

test('switch an effect to Glass and edit its labelled settings', async ({ page }) => {
  await page.goto('/?test')
  await new CanvasHelper(page).waitForInit()
  const themeModule = await pageModule<typeof ThemeModule>(page, '/src/app/shell/theme/index.ts')
  const id = await themeModule.evaluate(async (module) => {
    module.useAppTheme().setTheme('light')
    const editor = window.openPencil?.getStore?.()
    if (!editor) throw new Error('Editor unavailable')
    const id = editor.createShape('RECTANGLE', 100, 100, 180, 120)
    editor.updateNode(id, {
      effects: [
        {
          type: 'DROP_SHADOW',
          color: { r: 0, g: 0, b: 0, a: 0.25 },
          offset: { x: 0, y: 4 },
          radius: 12,
          spread: 0,
          visible: true
        }
      ]
    })
    editor.select([id])
    return id
  })
  const glass = () =>
    page.evaluate((id) => window.openPencil?.getStore?.().graph.getNode(id)?.effects[0], id)
  const section = page.getByRole('region', { name: 'Effects', exact: true })
  await section.getByRole('button', { name: 'Expand effect settings' }).click()
  await section.getByRole('combobox', { name: 'Effects', exact: true }).click()
  await page.getByRole('option', { name: 'Glass', exact: true }).click()
  await expect.poll(async () => (await glass())?.type).toBe('GLASS')

  for (const label of ['Light angle', 'Light intensity', 'Refraction', 'Depth', 'Dispersion']) {
    await expect(section.getByText(label, { exact: true })).toBeVisible()
  }
  await expect(section.getByText('Frost', { exact: true })).toBeVisible()
  await expect(section).toHaveScreenshot('inline-glass-light.png')

  const depth = section.getByRole('spinbutton', { name: 'Depth', exact: true })
  await depth.focus()
  await depth.fill('12')
  await depth.press('Enter')
  await expect.poll(async () => (await glass())?.glass?.depth).toBe(12)
})

test('switch an effect to Noise and Texture and edit their settings as Figma lays them out', async ({
  page
}) => {
  await page.goto('/?test')
  await new CanvasHelper(page).waitForInit()
  const scene = effectDriver(() => page)
  await scene.build()
  const effect = () => scene.effect()
  const section = page.getByRole('region', { name: 'Effects', exact: true })
  await section.getByRole('button', { name: 'Expand effect settings' }).click()
  await section.getByRole('combobox', { name: 'Effects', exact: true }).click()
  await page.getByRole('option', { name: 'Noise', exact: true }).click()
  // Figma 126 starts a noise monotone black at 25%, size 0.5, fully dense.
  await expect.poll(effect).toMatchObject({
    type: 'NOISE',
    color: { r: 0, g: 0, b: 0, a: 0.25 },
    noise: { noiseType: 'MONOTONE', noiseSize: { x: 0.5, y: 0.5 }, density: 1 }
  })
  await section.getByRole('button', { name: 'Duo', exact: true }).click()
  await expect
    .poll(async () => (await effect())?.noise?.secondaryColor)
    .toEqual({
      r: 1,
      g: 1,
      b: 1,
      a: 0.25
    })
  await expect(section).toHaveScreenshot('inline-noise-light.png')
  const density = section.getByRole('spinbutton', { name: 'Density', exact: true })
  await density.focus()
  await density.fill('40')
  await density.press('Enter')
  await expect.poll(async () => (await effect())?.noise?.density).toBe(0.4)

  await section.getByRole('combobox', { name: 'Effects', exact: true }).click()
  await page.getByRole('option', { name: 'Texture', exact: true }).click()
  await expect.poll(effect).toMatchObject({
    type: 'TEXTURE',
    texture: { noiseSize: { x: 4, y: 4 }, clipToShape: false }
  })
  await expect(section).toHaveScreenshot('inline-texture-light.png')
  await section.getByRole('checkbox', { name: 'Clip to shape', exact: true }).click()
  await expect.poll(async () => (await effect())?.texture?.clipToShape).toBe(true)
})

test('a drop shadow shows behind transparent areas until unchecked', async ({ page }) => {
  await page.goto('/?test')
  await new CanvasHelper(page).waitForInit()
  const id = await page.evaluate(() => {
    const editor = window.openPencil?.getStore?.()
    if (!editor) throw new Error('Editor unavailable')
    const id = editor.createShape('RECTANGLE', 100, 100, 180, 120)
    editor.updateNode(id, {
      effects: [
        {
          type: 'DROP_SHADOW',
          color: { r: 0, g: 0, b: 0, a: 0.25 },
          offset: { x: 0, y: 4 },
          radius: 12,
          spread: 0,
          visible: true
        }
      ]
    })
    editor.select([id])
    return id
  })
  const showBehind = () =>
    page.evaluate(
      (id) => window.openPencil?.getStore?.().graph.getNode(id)?.effects[0].showShadowBehindNode,
      id
    )
  const section = page.getByRole('region', { name: 'Effects', exact: true })
  await section.getByRole('button', { name: 'Expand effect settings' }).click()
  const checkbox = section.getByRole('checkbox', { name: 'Show behind transparent areas' })
  await expect(checkbox).toBeChecked()
  await checkbox.click()
  await expect(checkbox).not.toBeChecked()
  await expect.poll(showBehind).toBe(false)
  await section.getByRole('heading', { name: 'Effects' }).click()
  await expect(checkbox).not.toBeFocused()
  await page.keyboard.press('ControlOrMeta+z')
  await expect(checkbox).toBeChecked()
})

test('turn a layer blur progressive and drag where it ends', async ({ page }) => {
  await page.goto('/?test')
  const canvas = new CanvasHelper(page)
  await canvas.waitForInit()
  const id = await page.evaluate(() => {
    const editor = window.openPencil?.getStore?.()
    if (!editor) throw new Error('Editor unavailable')
    editor.state.zoom = 1
    editor.state.panX = 0
    editor.state.panY = 0
    const id = editor.createShape('RECTANGLE', 100, 100, 180, 120)
    editor.updateNode(id, {
      effects: [
        {
          type: 'LAYER_BLUR',
          color: { r: 0, g: 0, b: 0, a: 0 },
          offset: { x: 0, y: 0 },
          radius: 12,
          spread: 0,
          visible: true
        }
      ]
    })
    editor.select([id])
    return id
  })
  const blur = () =>
    page.evaluate((id) => window.openPencil?.getStore?.().graph.getNode(id)?.effects[0], id)
  const section = page.getByRole('region', { name: 'Effects', exact: true })
  await section.getByRole('button', { name: 'Expand effect settings' }).click()
  await expect(section.getByText('Blur', { exact: true })).toBeVisible()
  await section.getByRole('button', { name: 'Progressive', exact: true }).click()
  // As in Figma, a blur turned progressive runs from none at the top to its radius at the bottom.
  await expect
    .poll(async () => (await blur())?.progressive)
    .toEqual({ startRadius: 0, startOffset: { x: 0.5, y: 0 }, endOffset: { x: 0.5, y: 1 } })
  await expect(section.getByText('Start', { exact: true })).toBeVisible()
  await expect(section.getByText('End', { exact: true })).toBeVisible()

  const start = section.getByRole('spinbutton', { name: 'Start', exact: true })
  await start.focus()
  await start.fill('4')
  await start.press('Enter')
  await expect.poll(async () => (await blur())?.progressive?.startRadius).toBe(4)
  // While its settings are open, the canvas shows the blur's start and end in place of the selection.
  await canvas.waitForRender()
  expect(await canvas.screenshotCanvasRegion(380, 320)).toMatchSnapshot(
    'progressive-blur-handles.png'
  )

  // The end's handle sits at the bottom centre; a drag moves it to whole pixels of the layer.
  await canvas.drag(190, 220, 140.4, 190.4)
  await expect
    .poll(async () => (await blur())?.progressive?.endOffset)
    .toEqual({ x: 40 / 180, y: 0.75 })
  await canvas.undo()
  await expect.poll(async () => (await blur())?.progressive?.endOffset).toEqual({ x: 0.5, y: 1 })

  await section.getByRole('button', { name: 'Uniform', exact: true }).click()
  await expect.poll(async () => (await blur())?.progressive).toBeUndefined()
})

// Figma desktop 126: each drag in a colour picker is one undo step, and Escape closes the picker
// keeping them.
test('each drag in a shadow’s colour picker is one undo step that Escape keeps', async ({
  page
}) => {
  await page.goto('/?test')
  const canvas = new CanvasHelper(page)
  await canvas.waitForInit()
  const shadow = effectDriver(() => page)
  await shadow.build()
  await canvas.clearHistory()
  const color = async () => {
    const effect = await shadow.effect()
    if (!effect) throw new Error('The shadow is gone')
    return effect.color
  }
  const before = await color()

  const section = page.getByRole('region', { name: 'Effects', exact: true })
  await section.getByRole('button', { name: 'Expand effect settings' }).click()
  await section
    .locator('[data-property="effect-color"]')
    .getByRole('button', { name: 'Edit color' })
    .click()
  const area = page.locator('[data-picker-content] .cursor-crosshair').first()
  const box = await area.boundingBox()
  if (!box) throw new Error('Missing colour area')
  const at = (x: number, y: number) => ({ x: box.x + box.width * x, y: box.y + box.height * y })
  async function drag(from: Vector, to: Vector) {
    await page.mouse.move(from.x, from.y)
    await page.mouse.down()
    await page.mouse.move(to.x, to.y, { steps: 8 })
    await page.mouse.up()
  }
  await drag(at(0.9, 0.1), at(0.5, 0.4))
  const first = await color()
  await drag(at(0.5, 0.4), at(0.2, 0.3))
  const second = await color()
  expect(first).not.toEqual(before)
  expect(second).not.toEqual(first)

  await page.keyboard.press('Escape')
  await expect(page.locator('[data-picker-content]')).toBeHidden()
  expect(await color()).toEqual(second)
  await canvas.undo()
  await expect.poll(color).toEqual(first)
  await canvas.undo()
  await expect.poll(color).toEqual(before)
  canvas.assertNoErrors()
})

test('a text layer’s shadow shows Spread disabled at 0, with Figma’s reason', async ({ page }) => {
  await page.goto('/?test')
  await new CanvasHelper(page).waitForInit()
  const ids = await page.evaluate(() => {
    const editor = window.openPencil?.getStore?.()
    if (!editor) throw new Error('Editor unavailable')
    const effects = [
      {
        type: 'DROP_SHADOW' as const,
        color: { r: 0, g: 0, b: 0, a: 1 },
        offset: { x: 0, y: 0 },
        radius: 47,
        spread: 12,
        visible: true
      }
    ]
    const text = editor.createShape('TEXT', 100, 100, 180, 40)
    const rect = editor.createShape('RECTANGLE', 100, 200, 180, 120)
    editor.updateNode(text, { effects })
    editor.updateNode(rect, { effects })
    editor.select([text])
    return { text, rect }
  })
  const section = page.getByRole('region', { name: 'Effects', exact: true })
  await section.getByRole('button', { name: 'Expand effect settings' }).click()
  const reason = 'Spread is only supported for rectangles, ellipses, frames, and components'
  const disabled = section.getByRole('spinbutton', { name: reason })
  await expect(disabled).toBeDisabled()
  await expect(disabled).toHaveText('0')

  // The settings stay open for the next selection.
  await page.evaluate((id) => window.openPencil?.getStore?.().select([id]), ids.rect)
  const spread = section.getByRole('spinbutton', { name: 'Spread', exact: true })
  await expect(spread).toBeEnabled()
  await expect(spread).toHaveText('12')
})
