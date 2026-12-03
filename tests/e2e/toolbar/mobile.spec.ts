import { expect, test } from '@playwright/test'

import { CanvasHelper } from '#tests/helpers/canvas'

for (const animations of ['system', 'off'] as const) {
  test.describe(`mobile toolbar with animations ${animations}`, () => {
    test.use({
      storageState: async ({ baseURL }, use) => {
        if (!baseURL) throw new Error('Browser test baseURL is required')
        await use({
          cookies: [],
          origins: [
            {
              origin: new URL(baseURL).origin,
              localStorage: [
                {
                  name: 'open-pencil:preferences:v1',
                  value: JSON.stringify({ version: 1, appearance: { animations } })
                }
              ]
            }
          ]
        })
      }
    })
    test('retains keyboard navigation', async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 })
      await page.goto('/?test')
      const canvas = new CanvasHelper(page)
      await canvas.waitForInit()
      const toolbar = page.getByTestId('mobile-toolbar-container')
      await expect(toolbar).toHaveAttribute('role', 'toolbar')
      const tools = page.getByTestId('mobile-toolbar-tools')
      await expect(tools).toBeVisible()
      // Each page of tools fits the bar, so none scrolls sideways.
      const edit = page.getByTestId('mobile-toolbar-edit')
      let toolPages = 0
      while ((await edit.count()) === 0) {
        // The page leaving slides out beside the one arriving; measure once it has gone.
        await expect(tools).toHaveCount(1)
        await expect(tools).toHaveAttribute('data-page', String(toolPages))
        expect(await toolbar.evaluate((bar) => bar.scrollWidth - bar.clientWidth)).toBe(0)
        toolPages++
        await page.getByTestId('mobile-toolbar-next').click()
        await expect(tools.or(edit).first()).toBeVisible()
      }
      expect(toolPages).toBeGreaterThan(1)
      await expect(edit).toBeVisible()
      await expect(tools).toHaveCount(0)
      const first = edit.getByRole('button').first()
      await expect(first).toHaveAttribute('aria-label', /.+/)
      await first.focus()
      await first.press('ArrowRight')
      await expect(edit.getByRole('button').nth(1)).toBeFocused()
      await page.getByTestId('mobile-toolbar-prev').click()
      await expect(tools).toHaveCount(1)
      await expect(tools).toHaveAttribute('data-page', String(toolPages - 1))
      await expect(edit).toHaveCount(0)
      await expect(tools.getByRole('button').first()).toHaveAttribute('aria-label', /.+/)
      canvas.assertNoErrors()
    })
  })
}
