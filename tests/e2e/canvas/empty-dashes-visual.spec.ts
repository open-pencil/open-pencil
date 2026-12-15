import { expect, test, useEditorSetupWithClear } from '#tests/e2e/fixtures'
import { strokeSceneDriver } from '#tests/helpers/canvas/strokes/driver'

const editor = useEditorSetupWithClear('/?test&no-chrome&no-rulers')
const scene = strokeSceneDriver(() => editor.page, 'createEmptyDashesScene')

test('dashes of no length or a negative one draw solid strokes', async () => {
  await scene.show()
  await editor.canvas.waitForRender()
  editor.canvas.assertNoErrors()
  // As strict per pixel as the dash ends snapshot, so a faint or misplaced dash counts.
  expect(await editor.canvas.screenshotCanvasRegion()).toMatchSnapshot('empty-dashes.png', {
    threshold: 0.05
  })
})
