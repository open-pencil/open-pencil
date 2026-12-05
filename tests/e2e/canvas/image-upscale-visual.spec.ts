import { expect, test, useEditorSetupWithClear } from '#tests/e2e/fixtures'
import type * as MagnifiedImageScenes from '#tests/helpers/canvas/image-upscale/scene'
import { pageScene, showView, waitForSettledScene } from '#tests/helpers/canvas/page-scene'
import { contrastingBlocksPNG, exportedPNG } from '#tests/helpers/canvas/raster-images'

const editor = useEditorSetupWithClear('/?test&no-chrome&no-rulers')

const ONE_PIXEL_BLOCKS = { width: 1, height: 1 }
const TILES_WIDTH = 600
const TILES_HEIGHT = 280

async function buildMagnifiedImages() {
  return pageScene<typeof MagnifiedImageScenes>(
    () => editor.page,
    '/tests/helpers/canvas/image-upscale/scene.ts'
  ).build('createMagnifiedImageScene', await contrastingBlocksPNG(editor.page, ONE_PIXEL_BLOCKS))
}

test('a magnified image keeps its pixels square on the canvas', async () => {
  await showView(editor.page, { zoom: 1, panX: 0, panY: 0 })
  await buildMagnifiedImages()
  await waitForSettledScene(editor.page)
  editor.canvas.assertNoErrors()
  expect(await editor.canvas.screenshotCanvasRegion(TILES_WIDTH, TILES_HEIGHT)).toMatchSnapshot(
    'image-upscale-canvas.png'
  )
})

test('a magnified image keeps its pixels square in a PNG export at 2x', async () => {
  const ids = await buildMagnifiedImages()
  expect(await exportedPNG(editor.page, ids, 2)).toMatchSnapshot('image-upscale-export.png', {
    maxDiffPixelRatio: 0,
    threshold: 0
  })
})
