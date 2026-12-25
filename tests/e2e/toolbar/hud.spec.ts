import { expect, test, openEditor } from '#tests/e2e/fixtures'

test('mobile file menu opens with the keyboard and returns focus on Escape', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const canvas = await openEditor(page)
  const trigger = page.getByRole('button', { name: 'File', exact: true })
  await trigger.focus()
  await trigger.press('Enter')
  await expect(page.getByRole('menuitem', { name: 'New', exact: true })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(trigger).toBeFocused()
  await expect(page.getByRole('menu')).toHaveCount(0)
  canvas.assertNoErrors()
})
