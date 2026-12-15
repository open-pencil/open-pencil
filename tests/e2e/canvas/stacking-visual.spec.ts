import { expect, test, useEditorSetupWithClear } from '#tests/e2e/fixtures'
import { stackingSceneDriver } from '#tests/helpers/canvas/stacking/driver'

const editor = useEditorSetupWithClear('/?test&no-chrome&no-rulers')
const scene = stackingSceneDriver(() => editor.page)

// The overlap's pixels are checked in packages/core/tests/canvas/stacking.test.ts.
test('auto layout draws its first layer on top when it stacks it first', async () => {
  await scene.show()
  await editor.canvas.waitForRender()
  editor.canvas.assertNoErrors()
  expect(await editor.canvas.screenshotCanvasRegion()).toMatchSnapshot('stacking.png')
})
