import { expect, test, useEditorSetupWithClear } from '#tests/e2e/fixtures'
import { frameHeaderDriver } from '#tests/helpers/canvas/frame-header/driver'

const editor = useEditorSetupWithClear('/?test&no-chrome&no-rulers')
const frames = frameHeaderDriver(
  () => editor.page,
  () => editor.canvas
)

test('titles show their marks in the order chosen, and their buttons where there is room', async () => {
  const ids = await frames.scene.build('titles')
  await frames.showTitles(
    ['size', 'name', 'status'],
    ['export', 'chat', 'more'],
    Object.values(ids)
  )
  editor.canvas.assertNoErrors()
  const buffer = await editor.canvas.screenshotCanvasRegion()
  expect(buffer).toMatchSnapshot('title-marks.png', { maxDiffPixelRatio: 0, threshold: 0 })
})
