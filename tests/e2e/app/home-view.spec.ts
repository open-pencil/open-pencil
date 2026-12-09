import { expect, test } from '#tests/e2e/fixtures'

// The view switch shows once there is a file to arrange.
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
              value: JSON.stringify([
                {
                  id: 'local:/design.fig',
                  kind: 'local',
                  path: '/design.fig',
                  name: 'Recent design',
                  updatedAt: '2026-01-01T00:00:00.000Z'
                }
              ])
            }
          ]
        }
      ]
    })
  }
})

for (const width of [390, 1280]) {
  test(`home view selection remains selected and persists at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 })
    await page.goto('/?recent-files')
    const home = page.getByTestId('recent-files-home')
    await expect(home).toBeVisible()
    const grid = home.getByRole('button', { name: 'Grid view', exact: true })
    const list = home.getByRole('button', { name: 'List view', exact: true })
    await expect(grid).toHaveCount(1)
    await expect(grid).toHaveAttribute('aria-pressed', 'true')
    await grid.click()
    await expect(grid).toHaveAttribute('aria-pressed', 'true')
    await list.click()
    await expect(list).toHaveAttribute('aria-pressed', 'true')
    await page.reload()
    await expect(list).toHaveAttribute('aria-pressed', 'true')
  })
}

test.describe('on a phone', () => {
  // A touch screen the size of an iPhone 12 to 15 in CSS pixels, so Home draws touch-sized controls.
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } })

  test('shows the place, actions, and what to create above the files without overflow', async ({
    page
  }) => {
    await page.goto('/?recent-files')
    const header = page.getByTestId('home-phone-header')
    await expect(header).toBeVisible()
    for (const kind of ['design', 'board', 'slides', 'pixel']) {
      await expect(header.getByTestId(`home-new-${kind}`)).toBeInViewport()
    }
    await expect(header.getByRole('button', { name: 'Recent' })).toBeVisible()
    await expect(page.getByRole('searchbox')).toHaveCount(0)
    await header.getByTestId('home-search-open').click()
    await expect(page.getByRole('searchbox')).toBeFocused()
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth
    )
    expect(overflow).toBeLessThanOrEqual(0)
  })
})
