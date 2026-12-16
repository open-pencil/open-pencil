import { expect, test, useEditorSetupWithClear } from '#tests/e2e/fixtures'

const editor = useEditorSetupWithClear()

function turn() {
  return editor.page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    const [id] = store?.state.selectedIds ?? []
    const node = id ? store?.graph.getNode(id) : undefined
    return node && [node.rotation, node.skew]
  })
}

const menu = () => editor.page.getByTestId('isometric-menu')
const item = (name: string) => editor.page.getByTestId(`isometric-${name}`)
const field = () => editor.page.locator('[data-property="skew"]')

test.beforeEach(async () => {
  await editor.canvas.drawRect(200, 200, 120, 120)
  await editor.canvas.waitForRender()
})

test('the cube menu lays a layer on a face, marks it, and lays it flat', async () => {
  await expect(field()).toHaveCount(0)
  await menu().click()
  await expect(item('flat')).toBeDisabled()
  await item('left').click()
  expect(await turn()).toEqual([30, 30])
  await expect(field()).toBeVisible()

  await menu().click()
  await expect(item('left')).toBeChecked()
  await expect(item('top')).not.toBeChecked()
  await expect(item('skew')).toHaveCount(0)
  await item('flat').click()
  expect(await turn()).toEqual([0, 0])
})

test('Skew… opens the field ready to type, and undo takes the angle back', async () => {
  await menu().click()
  await item('skew').click()
  await expect(field().locator('input')).toBeFocused()
  await editor.page.keyboard.type('20')
  await editor.page.keyboard.press('Enter')
  expect(await turn()).toEqual([0, 20])
  await editor.canvas.undo()
  expect(await turn()).toEqual([0, 0])
})

test('the canvas menu and the Object menu offer the isometric faces', async () => {
  await editor.canvas.canvas.click({ button: 'right', position: { x: 260, y: 260 } })
  await editor.page.getByRole('menuitem', { name: 'Isometric' }).hover()
  await editor.page.getByRole('menuitem', { name: 'Top face' }).click()
  expect(await turn()).toEqual([30, -30])

  await editor.page.getByRole('menubar').getByRole('menuitem', { name: 'Object' }).click()
  await editor.page.getByRole('menuitem', { name: 'Isometric' }).hover()
  await editor.page.getByRole('menuitem', { name: 'Lay flat' }).click()
  await expect.poll(turn).toEqual([0, 0])
})
