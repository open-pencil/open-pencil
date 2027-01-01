import { expect, test, useEditorSetupWithClear } from '#tests/e2e/fixtures'
import type * as ContainerScenes from '#tests/helpers/canvas/corners/containers'
import { pageScene } from '#tests/helpers/canvas/page-scene'

const editor = useEditorSetupWithClear('/?test&no-chrome&no-rulers')
const scenes = pageScene<typeof ContainerScenes>(
  () => editor.page,
  '/tests/helpers/canvas/corners/containers.ts'
)

test('sections and component sets fill and stroke each corner by its own radius', async () => {
  await scenes.build('createContainerCornersScene')
  await editor.canvas.waitForRender()
  editor.canvas.assertNoErrors()
  expect(await editor.canvas.screenshotCanvasRegion()).toMatchSnapshot('container-corners.png', {
    threshold: 0.05
  })
})
