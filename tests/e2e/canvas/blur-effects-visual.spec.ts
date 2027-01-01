import { test, useEditorSetupWithClear } from '#tests/e2e/fixtures'
import { backgroundBlurFillsDriver, blurEffectsDriver } from '#tests/helpers/canvas/effects/driver'
import { expectCanvas } from '#tests/helpers/canvas/page-scene'

const editor = useEditorSetupWithClear('/?test&no-chrome&no-rulers')
const scene = blurEffectsDriver(() => editor.page)
const fillsScene = backgroundBlurFillsDriver(() => editor.page)

// The falloff itself is checked against Figma's pixels in packages/core/tests/canvas/blur.test.ts.
test('blur effects draw with Figma’s falloff', async () => {
  await scene.show()
  await editor.canvas.waitForRender()
  await expectCanvas(editor.canvas, 'blur-effects')
})

// Cropped to the two cases, so blurring the whole box, as before, fails the comparison.
test('background blur shows under the fills a layer holds alone', async () => {
  await fillsScene.show()
  await editor.canvas.waitForRender()
  await expectCanvas(editor.canvas, 'background-blur-fills', {
    region: { width: 380, height: 140 }
  })
})
