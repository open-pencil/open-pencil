import { expect, test } from '#tests/e2e/fixtures'
import { CanvasHelper } from '#tests/helpers/canvas'

test('a document tab previews its cover on hover, and the card follows along the tabs', async ({
  page
}) => {
  await page.goto('/?test')
  const canvas = new CanvasHelper(page)
  await canvas.waitForInit()
  await canvas.drawRect(200, 200, 300, 200)
  await page.getByTestId('tabbar-new').click()
  await page.getByRole('button', { name: 'Design', exact: true }).click()

  const items = page.locator('[data-slot="tab-item"]')
  await expect(items).toHaveCount(2)
  const card = page.getByTestId('tabbar-preview')

  // The drawn document left the front, so its card shows the cover it drew then.
  await items.nth(0).hover()
  await expect(card).toBeVisible()
  await expect(card.locator('img')).toBeVisible()
  await expect(card).toContainText('Edited')

  // Along the tabs the same card swaps to the empty document, which has no cover yet.
  await items.nth(1).hover()
  await expect(card).toBeVisible()
  await expect(card.locator('img')).toHaveCount(0)

  // Leaving the tabs puts the card away, and so does a press.
  await page.getByTestId('tabbar-new').hover()
  await expect(card).toHaveCount(0)
  await items.nth(0).hover()
  await expect(card).toBeVisible()
  await page.mouse.down()
  await expect(card).toHaveCount(0)
  await page.mouse.up()
})
