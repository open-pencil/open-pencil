import { expect, test, useEditorSetupWithClear } from '#tests/e2e/fixtures'
import { largeGroupDriver } from '#tests/helpers/canvas/large-group/driver'

const editor = useEditorSetupWithClear('/?test&no-chrome&no-rulers')
const scene = largeGroupDriver(() => editor.canvas)

test('frames stay drawn when they are grouped into a large group', async () => {
  await scene.showFrames()
  await scene.groupAll()
  editor.canvas.assertNoErrors()
  expect(await editor.canvas.screenshotCanvasRegion()).toMatchSnapshot('large-group.png')
})
