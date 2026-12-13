import type { Page } from '@playwright/test'

import { allowAppBoot, APP_BOOT_TIMEOUT_MS, expect, test } from '#tests/e2e/fixtures'

/** Loads Home, or loads it again, within the app's own startup budget. */
async function showHome(page: Page, load: 'open' | 'reload' = 'open') {
  allowAppBoot()
  if (load === 'open') await page.goto('/?recent-files')
  else await page.reload()
  await expect(page.getByTestId('recent-files-home')).toBeVisible({ timeout: APP_BOOT_TIMEOUT_MS })
}

test.describe('a populated recent files list', () => {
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
                value: JSON.stringify({ version: 1, onboarding: { aiSetup: 'done' } })
              },
              {
                name: 'open-pencil:recent-documents',
                value: JSON.stringify(
                  Array.from({ length: 12 }, (_, index) => ({
                    id: `local:/design-${index}.fig`,
                    kind: 'local',
                    path: `/design-${index}.fig`,
                    name: `Recent design ${index}`,
                    updatedAt: '2026-01-01T00:00:00.000Z'
                  }))
                )
              }
            ]
          }
        ]
      })
    }
  })

  test('a file leaves Recents from its menu, which keeps no clear-all control', async ({
    page
  }) => {
    await showHome(page)
    // As in Figma's Recents, the list has no control that clears all of it.
    await expect(
      page.getByTestId('recent-files-home').getByRole('button', { name: /clear/i })
    ).toHaveCount(0)
    const openButton = (name: RegExp) =>
      page.locator('[data-slot="trigger"]').and(page.getByRole('button', { name }))
    const removed = openButton(/Recent design 0\b/)
    await expect(removed).toHaveCount(1)

    await page.getByRole('button', { name: 'Actions for Recent design 0', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Remove from recent', exact: true }).click()
    await expect(removed).toHaveCount(0)
    await expect(openButton(/Recent design 1\b/)).toHaveCount(1)

    await showHome(page, 'reload')
    await expect(openButton(/Recent design 1\b/)).toHaveCount(1)
    await expect(removed).toHaveCount(0)

    // The list view offers the same item, from a right-click as well as the ⋯ button.
    await page.getByRole('button', { name: 'List view', exact: true }).click()
    const listed = openButton(/Recent design 1\b/)
    await listed.click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'Remove from recent', exact: true }).click()
    await expect(listed).toHaveCount(0)
    await expect(openButton(/Recent design 2\b/)).toHaveCount(1)
  })

  test('the recent files limit in General settings updates the list and persists', async ({
    page
  }) => {
    await showHome(page)
    // Each file's open button, not its actions menu.
    const documents = page
      .locator('[data-slot="trigger"]')
      .and(page.getByRole('button', { name: /Recent design/ }))
    await expect(documents).toHaveCount(10)

    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+,' : 'Control+,')
    const limit = page.getByRole('combobox', { name: 'Number of recent files' })
    await limit.click()
    await page.getByRole('option', { name: '25', exact: true }).click()
    await page.getByTestId('app-settings-done').click()
    await expect(documents).toHaveCount(12)

    await showHome(page, 'reload')
    await expect(documents).toHaveCount(12)
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+,' : 'Control+,')
    await expect(limit).toHaveText('25')
  })
})

test.describe('on a phone', () => {
  // A touch screen: a narrow desktop window keeps mouse-sized controls and focuses the search.
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } })

  test('keeps the New tab layout usable', async ({ page }) => {
    await showHome(page)

    // Search waits behind its button, so no keyboard rises over the page until it is wanted.
    const openSearch = page.getByTestId('home-search-open')
    await expect(openSearch).toBeVisible()
    await expect(page.getByRole('searchbox', { name: 'Search files…' })).toHaveCount(0)
    await openSearch.click()
    const search = page.getByRole('searchbox', { name: 'Search files…' })
    await expect(search).toHaveAttribute('placeholder', 'Search files…')
    await expect(search).toBeFocused()
    await expect(page.getByTestId('home-open-file')).toBeVisible()
    await expect(page.getByTestId('home-new-design')).toBeVisible()
    await expect(page.getByTestId('recent-files-home')).toHaveJSProperty(
      'scrollWidth',
      await page.getByTestId('recent-files-home').evaluate((element) => element.clientWidth)
    )
  })
})

test('a narrow window with a mouse keeps mouse-sized controls and a wide one focuses the search', async ({
  page
}) => {
  await page.setViewportSize({ width: 600, height: 800 })
  await showHome(page)

  // A narrow window lays Home out as a phone does, search behind its button, but with medium
  // buttons, 32 px tall; touch screens get the 36 px large ones.
  await expect(page.getByTestId('home-search-open')).toBeVisible()
  expect((await page.getByTestId('home-open-file').boundingBox())?.height).toBe(32)
  expect((await page.getByTestId('home-search-open').boundingBox())?.height).toBe(32)

  await page.setViewportSize({ width: 1000, height: 800 })
  await showHome(page, 'reload')
  await expect(page.getByRole('searchbox', { name: 'Search files…' })).toBeFocused()
})

test('opens to the recent-files home and starts a new document', async ({ page }) => {
  await showHome(page)

  await expect(page.getByTestId('recent-files-home')).toBeVisible()
  await expect(page.getByText('No recent files yet')).toBeVisible()
  await expect(page.getByTestId('tabbar-tab')).toHaveCount(1)

  await page.getByTestId('home-new-design').click()

  // Home stays pinned first and never closes; the design opens beside it.
  await expect(page.getByTestId('recent-files-home')).toBeHidden()
  const tabs = page.getByTestId('tabbar-tab')
  await expect(tabs).toHaveCount(2)
  await expect(tabs.last()).toContainText('Untitled')
  await expect(page.getByTestId('tabbar-close')).toHaveCount(1)

  await page.getByTestId('tabbar-new').click()

  await expect(page.getByTestId('recent-files-home')).toBeVisible()
  await expect(tabs).toHaveCount(3)
  await expect(tabs.last()).toContainText('New tab')
  await expect(page.getByRole('searchbox', { name: 'Search files…' })).toBeFocused()
  await expect(page.getByTestId('tabbar-close')).toHaveCount(2)

  const design = page.locator('[data-slot="tab-item"]').filter({ hasText: 'Untitled' })
  await design.click()
  await expect(page.getByTestId('recent-files-home')).toBeHidden()
  await design.hover()
  await design.getByTestId('tabbar-close').click()

  await expect(tabs).toHaveCount(2)
  await expect(page.getByTestId('recent-files-home')).toBeVisible()
})
