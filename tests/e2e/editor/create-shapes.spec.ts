import { expect, test, useEditorSetupWithClear } from '#tests/e2e/fixtures'
import { getPageChildren } from '#tests/helpers/store'

const editor = useEditorSetupWithClear('/?test&no-chrome&no-rulers')

test('empty canvas', async () => {
  expect(await getPageChildren(editor.page)).toEqual([])
})

test('draw rectangle', async () => {
  await editor.canvas.drawRect(100, 100, 200, 150)
  const [rectangle] = await getPageChildren(editor.page)
  expect(rectangle).toMatchObject({ type: 'RECTANGLE', x: 100, y: 100, width: 200, height: 150 })
})

test('draw ellipse', async () => {
  await editor.canvas.drawEllipse(100, 100, 200, 150)
  const [ellipse] = await getPageChildren(editor.page)
  expect(ellipse).toMatchObject({ type: 'ELLIPSE', x: 100, y: 100, width: 200, height: 150 })
})

test('draw rectangle then move it', async () => {
  await editor.canvas.drawRect(100, 100, 200, 150)
  await editor.canvas.selectTool('select')
  await editor.canvas.drag(200, 175, 400, 300)
  await editor.canvas.waitForRender()
  const [moved] = await getPageChildren(editor.page)
  expect(moved).toMatchObject({ type: 'RECTANGLE', x: 300, y: 225, width: 200, height: 150 })
})

test('draw and delete', async () => {
  await editor.canvas.drawRect(100, 100, 200, 150)
  await editor.canvas.deleteSelection()
  expect(await getPageChildren(editor.page)).toEqual([])
})

test('draw and undo', async () => {
  await editor.canvas.drawRect(100, 100, 200, 150)
  await editor.canvas.undo()
  expect(await getPageChildren(editor.page)).toEqual([])
})
