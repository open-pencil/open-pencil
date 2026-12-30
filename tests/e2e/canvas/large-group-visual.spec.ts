import { expect, test, useEditorSetupWithClear } from '#tests/e2e/fixtures'
import { largeGroupDriver } from '#tests/helpers/canvas/large-group/driver'

const editor = useEditorSetupWithClear('/?test&no-chrome&no-rulers')
const scene = largeGroupDriver(() => editor.canvas)

test('frames stay drawn when they are grouped into a large group', async () => {
  await scene.showFrames()
  await scene.groupAll()
  // Grouped and ungrouped frames look the same, so the snapshot alone can't tell that they grouped.
  expect(await scene.layers()).toEqual([
    { type: 'GROUP', children: ['frame 1', 'frame 2', 'frame 3'] }
  ])
  editor.canvas.assertNoErrors()
  expect(await editor.canvas.screenshotCanvasRegion()).toMatchSnapshot('large-group.png')
})
