import { expect, test, useEditorSetupWithClear } from '#tests/e2e/fixtures'
import {
  innerShadowSpreadDriver,
  shadowSilhouetteDriver
} from '#tests/helpers/canvas/effects/driver'

const editor = useEditorSetupWithClear('/?test&no-chrome&no-rulers')
const scene = shadowSilhouetteDriver(() => editor.page)
const spreadScene = innerShadowSpreadDriver(() => editor.page)

// The silhouettes are checked against Figma's pixels in packages/core/tests/canvas/shadows.test.ts.
test('shadows are cast from what each layer draws, as in Figma', async () => {
  await scene.show()
  await editor.canvas.waitForRender()
  editor.canvas.assertNoErrors()
  expect(await editor.canvas.screenshotCanvasRegion()).toMatchSnapshot('shadow-silhouettes.png')
})

// Cropped to the layer and compared closely: the spread moves one edge of the shadow by 10px.
test('an inner shadow cast from the silhouette shrinks by its spread', async () => {
  await spreadScene.show()
  await editor.canvas.waitForRender()
  editor.canvas.assertNoErrors()
  expect(await editor.canvas.screenshotCanvasRegion(230, 190)).toMatchSnapshot(
    'inner-shadow-spread.png',
    { threshold: 0.1 }
  )
})
