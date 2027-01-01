import { expect, test } from '#tests/e2e/fixtures'
import { CanvasHelper } from '#tests/helpers/canvas'
import { openAppMenu } from '#tests/helpers/menu'
import { getPageChildren } from '#tests/helpers/store'

test('Arrange spaces the edges the chosen action names', async ({ page }) => {
  await page.goto('/?test')
  const canvas = new CanvasHelper(page)
  await canvas.waitForInit()
  await canvas.drawRect(50, 200, 60, 60)
  await canvas.drawRect(250, 200, 80, 60)
  await canvas.drawRect(500, 200, 40, 60)
  await page.keyboard.press('ControlOrMeta+a')
  const lefts = async () => (await getPageChildren(page)).map(({ x }) => x)

  const menu = await openAppMenu(page, 'Arrange')
  await menu.getByRole('menuitem', { name: 'Distribute left' }).click()
  await expect.poll(lefts).toEqual([50, 275, 500])

  const reopened = await openAppMenu(page, 'Arrange')
  await reopened.getByRole('menuitem', { name: 'Distribute right' }).click()
  await expect.poll(lefts).toEqual([50, 245, 500])
  canvas.assertNoErrors()
})
