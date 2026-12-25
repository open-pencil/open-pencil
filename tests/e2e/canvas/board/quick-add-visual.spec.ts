import { expect, test, useEditorSetupWithClear } from '#tests/e2e/fixtures'
import { boardDriver } from '#tests/helpers/canvas/board-driver'
import { connectorDriver } from '#tests/helpers/canvas/connector-driver'

const editor = useEditorSetupWithClear('/?test&no-chrome&no-rulers')
const board = boardDriver(() => editor.page)
const connectors = connectorDriver(() => editor.page)

/** A handle covers few pixels of the canvas, so losing one must not pass as noise. */
const HANDLE_TOLERANCE = { maxDiffPixels: 50 }

test.afterEach(() => board.close())

test('a selected shape on a board shows quick-add handles, and on one what a click adds', async () => {
  await board.open()
  await connectors.showOrigin()
  const ids = await connectors.addBoxes([{ name: 'A', x: 0, y: 0, width: 160, height: 160 }])
  await connectors.select(ids.A)
  // Keep the pointer off the tab bar so its hover preview card does not cover the canvas.
  await editor.canvas.hover(400, 500)
  await editor.canvas.waitForRender()
  editor.canvas.assertNoErrors()
  expect(await editor.canvas.screenshotCanvasRegion(600, 320)).toMatchSnapshot(
    'quick-add-handles.png',
    HANDLE_TOLERANCE
  )
  const handle = connectors.point(180, 80)
  await editor.canvas.hover(handle.x, handle.y)
  await editor.canvas.waitForRender()
  editor.canvas.assertNoErrors()
  expect(await editor.canvas.screenshotCanvasRegion(600, 320)).toMatchSnapshot(
    'quick-add-preview.png',
    HANDLE_TOLERANCE
  )
})
