import type * as ThemeModule from '@/app/shell/theme'

import { expect, test } from '#tests/e2e/fixtures'
import { CanvasHelper } from '#tests/helpers/canvas'
import { pageModule } from '#tests/helpers/runner/browser/handle'

for (const theme of ['light', 'dark'] as const) {
  test(`typography groups remain directly editable in ${theme}`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 1200 })
    await page.goto('/?test')
    await new CanvasHelper(page).waitForInit()
    const themeModule = await pageModule<typeof ThemeModule>(page, '/src/app/shell/theme/index.ts')
    const id = await themeModule.evaluate(async (module, mode) => {
      module.useAppTheme().setTheme(mode)
      const editor = window.openPencil?.getStore?.()
      if (!editor) throw new Error('Editor unavailable')
      const id = editor.createShape('TEXT', 100, 100, 240, 80)
      editor.updateNode(id, { text: 'Typography review', fontSize: 24 })
      editor.select([id])
      return id
    }, theme)
    const section = page.getByRole('region', { name: 'Typography', exact: true })
    // A new text has no letter spacing in percent, as Figma shows it.
    await expect(section.locator('[data-property="letterSpacing"]')).toContainText('%')
    await expect(section.locator('[data-property="lineHeight"]')).toContainText('Auto')
    await expect(section).toHaveScreenshot(`typography-groups-${theme}.png`)
    await section.getByRole('button', { name: 'Align center horizontally', exact: true }).click()
    await expect
      .poll(() =>
        page.evaluate(
          (id) => window.openPencil?.getStore?.().graph.getNode(id)?.textAlignHorizontal,
          id
        )
      )
      .toBe('CENTER')
    await section.getByRole('switch', { name: 'Standard ligatures', exact: true }).click()
    await expect
      .poll(() =>
        page.evaluate(
          (id) =>
            window.openPencil
              ?.getStore?.()
              .graph.getNode(id)
              ?.fontFeatures.find((feature) => feature.tag === 'LIGA')?.enabled,
          id
        )
      )
      .toBe(false)
  })
}
