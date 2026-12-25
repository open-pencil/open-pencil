import type * as ThemeModule from '@/app/shell/theme'

import { expect, test } from '#tests/e2e/fixtures'
import { CanvasHelper } from '#tests/helpers/canvas'
import { pageModule } from '#tests/helpers/runner/browser/handle'

for (const theme of ['light', 'dark'] as const) {
  test(`mobile settings navigation and storage actions in ${theme}`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/?test')
    await new CanvasHelper(page).waitForInit()
    const themeModule = await pageModule<typeof ThemeModule>(page, '/src/app/shell/theme/index.ts')
    await themeModule.evaluate(async (themeModule, value) => {
      themeModule.useAppTheme().setTheme(value)
    }, theme)
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+,' : 'Control+,')
    const dialog = page.getByTestId('app-settings-dialog')
    await expect(dialog).toBeVisible()
    const section = dialog.getByRole('combobox', { name: 'Settings', exact: true })
    await section.click()
    await page.getByRole('option', { name: 'Models', exact: true }).click()
    await expect(page.getByTestId('settings-ai-panel')).toBeVisible()
    await expect(dialog).toHaveScreenshot(`mobile-settings-models-${theme}.png`)
    await section.click()
    await page.getByRole('option', { name: 'Storage', exact: true }).click()
    await expect(page.getByTestId('settings-storage-panel')).toBeVisible()
    await expect(dialog).toHaveScreenshot(`mobile-settings-storage-${theme}.png`)
  })
}
