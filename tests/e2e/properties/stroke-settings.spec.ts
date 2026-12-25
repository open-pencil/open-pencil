import type * as ThemeModule from '@/app/shell/theme'

import { expect, test } from '#tests/e2e/fixtures'
import { CanvasHelper } from '#tests/helpers/canvas'
import { pageModule } from '#tests/helpers/runner/browser/handle'

for (const theme of ['light', 'dark'] as const) {
  test(`stroke settings editing and dismissal in ${theme}`, async ({ page }) => {
    await page.goto('/?test')
    await new CanvasHelper(page).waitForInit()
    const themeModule = await pageModule<typeof ThemeModule>(page, '/src/app/shell/theme/index.ts')
    const ids = await themeModule.evaluate(async (module, mode) => {
      module.useAppTheme().setTheme(mode)
      const editor = window.openPencil?.getStore?.()
      if (!editor) throw new Error('Editor unavailable')
      const id = editor.createShape('RECTANGLE', 100, 100, 180, 120)
      const line = editor.createShape('LINE', 100, 300, 180, 0)
      for (const target of [id, line])
        editor.updateNode(target, {
          strokes: [
            {
              type: 'SOLID',
              color: { r: 0, g: 0, b: 0, a: 1 },
              weight: 2,
              opacity: 1,
              visible: true,
              align: 'CENTER'
            }
          ]
        })
      editor.select([id])
      return { id, line }
    }, theme)
    const section = page.getByRole('region', { name: 'Stroke', exact: true })
    await expect(section).toHaveScreenshot(`stroke-main-${theme}.png`)
    const trigger = section.getByRole('button', { name: 'Stroke settings' })
    await trigger.click()
    const dialog = page.getByRole('dialog', { name: 'Stroke settings' })
    await dialog.getByRole('switch', { name: 'Dashed stroke' }).click()
    const dash = dialog.getByRole('spinbutton', { name: 'Dash', exact: true })
    await dash.focus()
    await dash.fill('10')
    await dash.press('Enter')
    await expect
      .poll(() =>
        page.evaluate(
          (id) => window.openPencil?.getStore?.().graph.getNode(id)?.strokes[0].dashPattern?.[0],
          ids.id
        )
      )
      .toBe(10)
    await expect(dialog).toHaveScreenshot(`stroke-dashed-${theme}.png`)
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    await expect(trigger).toBeFocused()
    await trigger.click()
    await page.evaluate((id) => window.openPencil?.getStore?.().select([id]), ids.line)
    await dialog.getByRole('button', { name: 'Round cap', exact: true }).click()
    await expect
      .poll(() =>
        page.evaluate(
          (id) => window.openPencil?.getStore?.().graph.getNode(id)?.strokeCap,
          ids.line
        )
      )
      .toBe('ROUND')
    await expect
      .poll(() =>
        page.evaluate((id) => window.openPencil?.getStore?.().graph.getNode(id)?.strokeCap, ids.id)
      )
      .toBe('NONE')
    await expect(dialog).toHaveScreenshot(`stroke-line-${theme}.png`)
  })
}

test('a stroke cap names itself in a tooltip on keyboard focus, as on hover', async ({ page }) => {
  await page.goto('/?test')
  await new CanvasHelper(page).waitForInit()
  await page.evaluate(() => {
    const editor = window.openPencil?.getStore?.()
    if (!editor) throw new Error('Editor unavailable')
    const id = editor.createShape('RECTANGLE', 100, 100, 180, 120)
    editor.updateNode(id, {
      strokes: [
        {
          type: 'SOLID',
          color: { r: 0, g: 0, b: 0, a: 1 },
          weight: 2,
          opacity: 1,
          visible: true,
          align: 'CENTER'
        }
      ]
    })
    editor.select([id])
  })
  const section = page.getByRole('region', { name: 'Stroke', exact: true })
  await section.getByRole('button', { name: 'Stroke settings' }).click()
  const caps = page
    .getByRole('dialog', { name: 'Stroke settings' })
    .locator('[data-property="stroke-cap"]')
  const items = caps.locator('[data-slot="item"]')
  await items.first().focus()
  await page.keyboard.press('ArrowRight')
  await expect(items.nth(1)).toBeFocused()
  const name = await items.nth(1).getAttribute('aria-label')
  await expect(page.getByRole('tooltip')).toHaveText(name ?? '')

  await items.nth(2).hover()
  await expect(page.getByRole('tooltip')).toHaveText(
    (await items.nth(2).getAttribute('aria-label')) ?? ''
  )
})
