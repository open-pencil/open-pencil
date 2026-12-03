import { expect, test, useEditorSetupWithClear } from '#tests/e2e/fixtures'
import { createOverlay, island, startPreview } from '#tests/helpers/components/behaviours'

const editor = useEditorSetupWithClear('/?test&no-rulers')

/** A previewed overlay of `kind` in its frame: the island, its trigger, and an item of its content. */
async function previewed(kind: Parameters<typeof createOverlay>[1]) {
  const { frameId } = await createOverlay(editor.page, kind)
  await editor.canvas.waitForRender()
  await startPreview(editor.page)
  const screen = island(editor.page, frameId)
  return { screen, trigger: screen.locator('[aria-haspopup]'), apple: screen.getByText('Apple') }
}

test.afterEach(async () => {
  await editor.page.keyboard.press('Escape')
})

test('a popover opens on its trigger, and closes on Escape and on a press outside it', async () => {
  const { screen, trigger, apple } = await previewed('popover')
  await expect(apple).toBeHidden()
  await trigger.click()
  await expect(trigger).toHaveAttribute('aria-expanded', 'true')
  await expect(apple).toBeVisible()
  await editor.page.keyboard.press('Escape')
  await expect(apple).toBeHidden()
  await trigger.click()
  await expect(apple).toBeVisible()
  // The frame around it, away from the trigger and the content.
  await screen.click({ position: { x: 380, y: 220 } })
  await expect(apple).toBeHidden()
})

test('a tooltip shows while its trigger is hovered', async () => {
  const { trigger, apple } = await previewed('tooltip')
  await trigger.hover()
  await expect(apple).toBeVisible()
  await editor.page.mouse.move(0, 0)
  await expect(apple).toBeHidden()
})

test('Escape closes a tooltip the pointer opened, and stays in preview', async () => {
  const { trigger, apple } = await previewed('tooltip')
  await trigger.hover()
  await expect(apple).toBeVisible()
  await editor.page.keyboard.press('Escape')
  await expect(apple).toBeHidden()
  await expect(trigger).toBeVisible()
})

test('a tooltip focus opened stays open when the pointer leaves', async () => {
  const { trigger, apple } = await previewed('tooltip')
  await trigger.hover()
  await trigger.focus()
  await expect(apple).toBeVisible()
  await editor.page.mouse.move(0, 0)
  await expect(apple).toBeVisible()
  await trigger.blur()
  await expect(apple).toBeHidden()
})

test('a select takes the item chosen in it as the value its trigger shows', async () => {
  const { trigger, apple } = await previewed('select')
  await expect(trigger).toContainText('Pick a fruit')
  await trigger.click()
  await expect(trigger).toHaveAttribute('aria-expanded', 'true')
  // A heading in the list is not an item: pressing it chooses nothing.
  await trigger.locator('xpath=..').getByText('Fruits').click()
  await expect(trigger).toContainText('Pick a fruit')
  await expect(apple).toBeVisible()
  await trigger.locator('xpath=..').getByRole('option', { name: 'Banana' }).click()
  await expect(trigger).toContainText('Banana')
  await expect(apple).toBeHidden()
})

test('the keyboard opens a select on its first item, moves among items, and chooses one', async () => {
  const { screen, trigger } = await previewed('select')
  await trigger.focus()
  await editor.page.keyboard.press('ArrowDown')
  const apple = screen.getByRole('option', { name: 'Apple' })
  await expect(apple).toBeFocused()
  await editor.page.keyboard.press('ArrowDown')
  await expect(screen.getByRole('option', { name: 'Banana' })).toBeFocused()
  await editor.page.keyboard.press('Enter')
  await expect(trigger).toContainText('Banana')
  await expect(trigger).toBeFocused()
})

test('the arrows leave a popover closed; only lists open on them', async () => {
  const { trigger, apple } = await previewed('popover')
  await trigger.focus()
  await editor.page.keyboard.press('ArrowDown')
  await expect(apple).toBeHidden()
  await editor.page.keyboard.press('Enter')
  await expect(apple).toBeVisible()
})

test('a hover card stays open while focus is in its content', async () => {
  const { trigger, apple } = await previewed('hoverCard')
  await trigger.focus()
  await expect(apple).toBeVisible()
  // Focus moves into the content, as Tab to a link in it would.
  await apple.evaluate((layer) => {
    if (!(layer instanceof HTMLElement)) throw new Error('No layer')
    layer.tabIndex = -1
    layer.focus()
  })
  // Past the hover card's close delay.
  await editor.page.waitForTimeout(400)
  await expect(apple).toBeVisible()
})

test('a dropdown menu closes when an item is chosen', async () => {
  const { screen, trigger, apple } = await previewed('dropdownMenu')
  await trigger.click()
  await expect(screen.getByRole('menu')).toBeVisible()
  await apple.click()
  await expect(apple).toBeHidden()
})

test('a dialog dims its frame behind it while open, and Escape closes it', async () => {
  const { screen, trigger, apple } = await previewed('dialog')
  const backdrop = screen.locator('[data-island-backdrop]')
  await expect(backdrop).toHaveCount(0)
  await trigger.click()
  await expect(screen.getByRole('dialog', { name: 'Fruits' })).toBeVisible()
  await expect(backdrop).toHaveCount(1)
  await expect(apple).toBeVisible()
  await editor.page.keyboard.press('Escape')
  await expect(backdrop).toHaveCount(0)
  await expect(apple).toBeHidden()
})
