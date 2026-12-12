import { expect, test, useEditorSetup, withHeldClock } from '#tests/e2e/fixtures'

/** Past the wait before the first card, as the tab bar sets it. */
const PAST_OPEN_DELAY_MS = 400

const ctx = useEditorSetup('/?test', { clock: true })

test('a document tab previews its cover after a rest, and the card follows along the tabs', async () => {
  const { page, canvas } = ctx
  await canvas.drawRect(200, 200, 300, 200)
  await page.getByTestId('tabbar-new').click()
  await page.getByRole('button', { name: 'Design', exact: true }).click()

  const items = page.locator('[data-slot="tab-item"]')
  await expect(items).toHaveCount(2)
  const card = page.getByTestId('tabbar-preview')

  await withHeldClock(page, async () => {
    // The first card waits for the pointer to rest.
    await items.nth(0).hover()
    await expect(card).toHaveCount(0)
    await page.clock.runFor(PAST_OPEN_DELAY_MS)
    await expect(card).toBeVisible()

    // Along the tabs the same card swaps to the empty document at once, which has no cover yet.
    await items.nth(1).hover()
    await expect(card).toBeVisible()
    await expect(card.locator('img')).toHaveCount(0)

    // Leaving the tabs puts the card away, and the next one waits again.
    await page.getByTestId('tabbar-new').hover()
    await expect(card).toHaveCount(0)
    await items.nth(0).hover()
    await expect(card).toHaveCount(0)
    await page.clock.runFor(PAST_OPEN_DELAY_MS)
  })

  // The drawn document left the front, so its card shows the cover it drew then and its edit.
  await expect(card.locator('img')).toBeVisible()
  await expect(card.locator('[data-slot="metadata"]')).not.toBeEmpty()

  // A press puts the card away.
  await page.mouse.down()
  await expect(card).toHaveCount(0)
  await page.mouse.up()
})
