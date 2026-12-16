import { expect, test, useEditorSetupWithClear } from '#tests/e2e/fixtures'
import { strokeSceneDriver } from '#tests/helpers/canvas/strokes/driver'

const editor = useEditorSetupWithClear('/?test&no-chrome&no-rulers')
const scene = strokeSceneDriver(() => editor.page, 'createEmptyDashesScene')

test('dashes of no length or a negative one draw solid strokes', async () => {
  await scene.show()
  await editor.canvas.waitForRender()
  editor.canvas.assertNoErrors()
  // A whole missing stroke fits in the 1% of pixels that may differ by default, so none may here.
  expect(await editor.canvas.screenshotCanvasRegion()).toMatchSnapshot('empty-dashes.png', {
    maxDiffPixelRatio: 0,
    threshold: 0.05
  })
})
