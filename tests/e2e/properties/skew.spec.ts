import { expect, test, useEditorSetupWithClear } from '#tests/e2e/fixtures'
import { skewDriver } from '#tests/helpers/properties/skew-driver'

const editor = useEditorSetupWithClear()
const skew = skewDriver(() => editor.page)

test.beforeEach(async () => {
  await editor.canvas.drawRect(200, 200, 120, 120)
  await editor.canvas.waitForRender()
})

test('the cube menu lays a layer on a face, marks it, and lays it flat', async () => {
  await expect(skew.field()).toHaveCount(0)
  await skew.openMenu()
  await expect(skew.action('Lay flat')).toBeDisabled()
  await skew.face('Left face').click()
  expect(await skew.turn()).toEqual([30, 30])
  await expect(skew.field()).toBeVisible()

  await skew.openMenu()
  await expect(skew.face('Left face')).toBeChecked()
  await expect(skew.face('Top face')).not.toBeChecked()
  await expect(skew.action('Skew…')).toHaveCount(0)
  await skew.action('Lay flat').click()
  expect(await skew.turn()).toEqual([0, 0])
})

test('Skew… opens the field ready to type, and undo takes the angle back', async () => {
  await skew.openMenu()
  await skew.action('Skew…').click()
  await expect(skew.field().locator('input')).toBeFocused()
  await editor.page.keyboard.type('20')
  await editor.page.keyboard.press('Enter')
  expect(await skew.turn()).toEqual([0, 20])
  await editor.canvas.undo()
  expect(await skew.turn()).toEqual([0, 0])
})

test('the canvas menu and the Object menu offer the isometric faces', async () => {
  await editor.canvas.canvas.click({ button: 'right', position: { x: 260, y: 260 } })
  await skew.action('Isometric').hover()
  await skew.action('Top face').click()
  expect(await skew.turn()).toEqual([30, -30])

  await editor.page.getByRole('menubar').getByRole('menuitem', { name: 'Object' }).click()
  await skew.action('Isometric').hover()
  await skew.action('Lay flat').click()
  await expect.poll(skew.turn).toEqual([0, 0])
})
