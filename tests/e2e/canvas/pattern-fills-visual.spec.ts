import { test, useEditorSetupWithClear } from '#tests/e2e/fixtures'
import { expectCanvas, pageScene } from '#tests/helpers/canvas/page-scene'
import type * as PatternScenes from '#tests/helpers/canvas/patterns/scene'

const editor = useEditorSetupWithClear('/?test&no-chrome&no-rulers')
const scenes = pageScene<typeof PatternScenes>(
  () => editor.page,
  '/tests/helpers/canvas/patterns/scene.ts'
)

test('tiles pattern sources built from children, strokes, or hidden fills', async () => {
  await scenes.build('createPatternFillScene')
  await expectCanvas(editor.canvas, 'pattern-fills', { region: { width: 520, height: 200 } })
})

test("draws Figma's placeholder grid for a pattern with no source", async () => {
  await scenes.build('createUnsourcedPatternScene')
  // The grid's squares cover under 1% of the image, which the default ratio would forgive.
  await expectCanvas(editor.canvas, 'pattern-unsourced', {
    region: { width: 360, height: 300 },
    tolerance: { threshold: 0.1, maxDiffPixelRatio: 0.0005 }
  })
})
