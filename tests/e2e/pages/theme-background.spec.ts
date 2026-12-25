import type { Page } from '@playwright/test'

import type * as ThemeModule from '@/app/shell/theme'

import { expect, test } from '#tests/e2e/fixtures'
import { pageModule } from '#tests/helpers/runner/browser/handle'

// Recorded in Figma desktop 126: a page made in the dark theme is #1E1E1E, in the light one #F5F5F5.
// These specs open the app without CanvasHelper, whose init keeps other specs on the light page.

const DARK = 0x1e / 255
const LIGHT = 0.96

async function openFresh(page: Page) {
  await page.goto('/?test')
  await page.getByTestId('canvas-element').and(page.locator('[data-ready="1"]')).waitFor()
  await page.locator('#loader').waitFor({ state: 'detached' })
}

function currentPageColor(page: Page) {
  return page.evaluate(() => window.openPencil?.getStore?.()?.state.pageColor.r)
}

test('a new document and its new pages take the dark page in the dark theme', async ({ page }) => {
  await openFresh(page)
  expect(await currentPageColor(page)).toBeCloseTo(DARK, 3)
  const pageId = await page.evaluate(() => window.openPencil?.getStore?.()?.addPage())
  await expect
    .poll(() => page.evaluate(() => window.openPencil?.getStore?.()?.state.currentPageId))
    .toBe(pageId)
  expect(await currentPageColor(page)).toBeCloseTo(DARK, 3)
})

test('the light theme starts documents on the light page', async ({ page }) => {
  await openFresh(page)
  const themeModule = await pageModule<typeof ThemeModule>(page, '/src/app/shell/theme/index.ts')
  await themeModule.evaluate(async (themeModule) => {
    themeModule.setAppTheme('light')
  })
  // The theme setting persists, so the reloaded app starts a new document in it.
  await page.reload()
  await page.getByTestId('canvas-element').and(page.locator('[data-ready="1"]')).waitFor()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
  expect(await currentPageColor(page)).toBeCloseTo(LIGHT, 3)
})

test('a design started from Home takes the dark page in the dark theme', async ({ page }) => {
  await page.goto('/')
  await page.getByTestId('home-new-design').click()
  await page.getByTestId('canvas-element').and(page.locator('[data-ready="1"]')).waitFor()
  expect(await currentPageColor(page)).toBeCloseTo(DARK, 3)
})
