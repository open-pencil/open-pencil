import { expect, test, useEditorSetupWithClear } from '#tests/e2e/fixtures'
import { pageScene } from '#tests/helpers/canvas/page-scene'
import type * as SkewScenes from '#tests/helpers/canvas/skew/scene'

const editor = useEditorSetupWithClear('/?test&no-chrome&no-rulers')

test('skewed layers draw leaning, and clip and carry what they hold', async () => {
  await pageScene<typeof SkewScenes>(
    () => editor.page,
    '/tests/helpers/canvas/skew/scene.ts'
  ).build('createSkewedLayers')
  expect(await editor.canvas.screenshotCanvasRegion()).toMatchSnapshot('skewed-layers.png')
  editor.canvas.assertNoErrors()
})
