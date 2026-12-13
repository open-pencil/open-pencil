import { expect, test, useEditorSetupWithClear } from '#tests/e2e/fixtures'
import { junctionMitersDriver } from '#tests/helpers/canvas/junction-miters/driver'

const editor = useEditorSetupWithClear('/?test&no-chrome&no-rulers')
const scene = junctionMitersDriver(() => editor.page)

test('a region outline turning at a junction keeps its miter tip across a tile edge', async () => {
  const layers = await scene.show()
  for (const { tipX, boundsMinX } of layers) {
    expect(Math.floor(boundsMinX)).toBeLessThanOrEqual(tipX)
  }
  editor.canvas.assertNoErrors()
  expect(await editor.canvas.screenshotCanvasRegion()).toMatchSnapshot('junction-miters.png')
})
