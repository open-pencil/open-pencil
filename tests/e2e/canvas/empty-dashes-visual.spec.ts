import { test, useEditorSetupWithClear } from '#tests/e2e/fixtures'
import { expectCanvas } from '#tests/helpers/canvas/page-scene'
import { strokeSceneDriver } from '#tests/helpers/canvas/strokes/driver'

const editor = useEditorSetupWithClear('/?test&no-chrome&no-rulers')
const scene = strokeSceneDriver(() => editor.page, 'createEmptyDashesScene')

test('dashes of no length or a negative one draw solid strokes', async () => {
  await scene.show()
  await editor.canvas.waitForRender()
  // A whole missing stroke fits in the 1% of pixels that may differ by default, so none may here.
  await expectCanvas(editor.canvas, 'empty-dashes', {
    tolerance: {
      maxDiffPixelRatio: 0,
      threshold: 0.05
    }
  })
})
