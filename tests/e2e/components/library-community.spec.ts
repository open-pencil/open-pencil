import { expect, test } from '@playwright/test'

import { CanvasHelper } from '#tests/helpers/canvas'
import { serveCommunityLibrary } from '#tests/helpers/libraries/community'

test('uses a community gallery library beside the chosen source, read-only', async ({ page }) => {
  const gallery = await serveCommunityLibrary(page)
  const canvas = new CanvasHelper(page)
  await page.goto('/?test')
  await canvas.waitForInit()

  await page.getByTestId('left-panel-assets-tab').click()
  await page.getByRole('button', { name: 'Manage libraries' }).click()
  const manager = page.getByTestId('asset-libraries-dialog')
  const community = manager.getByRole('region', { name: 'Community' })
  await expect(community).toContainText('shadcn/ui')
  await expect(manager.getByLabel('Local', { exact: true })).toHaveAttribute('data-state', 'on')
  await community.getByRole('button', { name: 'Enable library' }).click()
  await expect(community.getByRole('button', { name: 'Disable library' })).toBeVisible()
  await expect(manager).toHaveScreenshot('library-community.png', { animations: 'disabled' })
  await page.keyboard.press('Escape')

  await page.getByRole('button', { name: 'List view' }).click()
  await page
    .getByTestId('asset-item')
    .filter({ hasText: 'Badge' })
    .getByTestId('asset-insert')
    .click()
  await expect
    .poll(() =>
      page.evaluate(() => {
        const store = window.openPencil?.getStore?.()
        return [...(store?.graph.getAllNodes() ?? [])]
          .filter((node) => node.type === 'INSTANCE')
          .map((node) => store?.graph.getNode(node.componentId ?? '')?.name)
      })
    )
    .toEqual(['Badge'])
  expect(gallery.unanswered.filter((path) => path.includes('/community/'))).toEqual([])
})
