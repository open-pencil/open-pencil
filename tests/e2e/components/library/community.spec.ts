import type { Page } from '@playwright/test'

import { expect, test } from '#tests/e2e/fixtures'
import { CanvasHelper } from '#tests/helpers/canvas'
import { instanceComponentNames, serveCommunityLibrary } from '#tests/helpers/libraries/community'

/** Opens Manage libraries over the stubbed gallery; returns the dialog and its Community group. */
async function openManager(page: Page) {
  const gallery = await serveCommunityLibrary(page)
  await page.goto('/?test')
  await new CanvasHelper(page).waitForInit()
  await page.getByTestId('left-panel-assets-tab').click()
  await page.getByRole('button', { name: 'Manage libraries' }).click()
  const manager = page.getByTestId('asset-libraries-dialog')
  return { gallery, manager, community: manager.getByRole('region', { name: 'Community' }) }
}

test('uses a community gallery library beside the chosen source, read-only', async ({ page }) => {
  const { gallery, manager, community } = await openManager(page)
  await expect(community).toContainText('shadcn/ui')
  await expect(community).toContainText('MIT License')
  await expect(manager.getByLabel('Local', { exact: true })).toHaveAttribute('data-state', 'on')
  await community.getByRole('button', { name: 'Enable library' }).click()
  await expect(community.getByRole('button', { name: 'Disable library' })).toBeVisible()
  await page.keyboard.press('Escape')

  await page.getByRole('button', { name: 'List view' }).click()
  await page
    .getByTestId('asset-item')
    .filter({ hasText: 'Badge' })
    .getByTestId('asset-insert')
    .click()
  await expect.poll(() => instanceComponentNames(page)).toEqual(['Badge'])
  expect(gallery.unanswered.filter((path) => path.includes('/community/'))).toEqual([])
})

test('shows community libraries in a group of their own', async ({ page }) => {
  const { manager, community } = await openManager(page)
  await community.getByRole('button', { name: 'Enable library' }).click()
  await expect(community.getByRole('button', { name: 'Disable library' })).toBeVisible()
  await expect(manager).toHaveScreenshot('library-community.png', { animations: 'disabled' })
})
