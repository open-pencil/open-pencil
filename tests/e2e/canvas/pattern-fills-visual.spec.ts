import { expect, test, useEditorSetupWithClear } from '#tests/e2e/fixtures'
import { pageScene, waitForSettledScene } from '#tests/helpers/canvas/page-scene'
import type * as PatternScenes from '#tests/helpers/canvas/patterns/scene'
import { exportedPNG } from '#tests/helpers/canvas/raster-images'

const editor = useEditorSetupWithClear('/?test&no-chrome&no-rulers')
const scenes = pageScene<typeof PatternScenes>(
  () => editor.page,
  '/tests/helpers/canvas/patterns/scene.ts'
)

test('tiles pattern sources built from children, strokes, or hidden fills', async () => {
  await scenes.build('createPatternFillScene')
  editor.canvas.assertNoErrors()
  expect(await editor.canvas.screenshotCanvasRegion(520, 200)).toMatchSnapshot('pattern-fills.png')
})

test('keeps the pattern source grid on the canvas and out of the exported PNG', async () => {
  const { target, control } = await scenes.build('createGriddedPatternExportScene')
  const before = await editor.canvas.screenshotCanvasRegion(360, 200)
  expect(before).toMatchSnapshot('blurred-pattern-source-grid.png')

  const png = await exportedPNG(editor.page, [target], 1)
  expect(png).toEqual(await exportedPNG(editor.page, [control], 1))

  await waitForSettledScene(editor.page)
  expect(await editor.canvas.screenshotCanvasRegion(360, 200)).toEqual(before)
  editor.canvas.assertNoErrors()
})
