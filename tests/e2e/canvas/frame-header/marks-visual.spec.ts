import { test, useEditorSetupWithClear } from '#tests/e2e/fixtures'
import { frameHeaderDriver } from '#tests/helpers/canvas/frame-header/driver'
import { expectCanvas } from '#tests/helpers/canvas/page-scene'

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
  await expectCanvas(editor.canvas, 'title-marks', { exact: true })
})
