import { expect, test, useEditorSetupWithClear } from '#tests/e2e/fixtures'
import { boardDriver } from '#tests/helpers/canvas/board-driver'
import { connectorDriver } from '#tests/helpers/canvas/connector-driver'

const editor = useEditorSetupWithClear('/?test&no-chrome&no-rulers')
const board = boardDriver(() => editor.page)
const connectors = connectorDriver(() => editor.page)

test.afterEach(() => board.close())

test('quick-add handles appear around a selected shape on a board', async () => {
  await board.open()
  await connectors.showOrigin()
  const ids = await connectors.addBoxes([{ name: 'A', x: 0, y: 0, width: 200, height: 200 }])
  await connectors.select(ids.A)
  // Keep the pointer off the tab bar so its hover preview card does not cover the canvas.
  await editor.canvas.hover(400, 350)
  await editor.canvas.waitForRender()
  editor.canvas.assertNoErrors()
  expect(await editor.canvas.screenshotCanvasRegion(420, 380)).toMatchSnapshot(
    'quick-add-handles.png'
  )
})
