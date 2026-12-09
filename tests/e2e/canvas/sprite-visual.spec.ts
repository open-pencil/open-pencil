import { expect, test, useEditorSetupWithClear } from '#tests/e2e/fixtures'
import { pageScene, showView, waitForSettledScene } from '#tests/helpers/canvas/page-scene'
import type * as SpriteScenes from '#tests/helpers/canvas/sprite/scene'

const editor = useEditorSetupWithClear('/?test&no-chrome&no-rulers')

test('a sprite draws its layers without seams where they meet', async () => {
  // At 23.7 the quadrants meet at 94.8 device pixels from the sprite's corner.
  await showView(editor.page, { zoom: 23.7, panX: -400, panY: -400 })
  await pageScene<typeof SpriteScenes>(
    () => editor.page,
    '/tests/helpers/canvas/sprite/scene.ts'
  ).build('createSpriteScene')
  await waitForSettledScene(editor.page)
  editor.canvas.assertNoErrors()
  expect(await editor.canvas.screenshotCanvasRegion(300, 300)).toMatchSnapshot(
    'sprite-quadrants.png',
    {
      maxDiffPixelRatio: 0,
      threshold: 0
    }
  )
})

test('a sprite draws the frame the Motion playhead stands on', async () => {
  await showView(editor.page, { zoom: 23.7, panX: -400, panY: -400 })
  const [spriteId] = await pageScene<typeof SpriteScenes>(
    () => editor.page,
    '/tests/helpers/canvas/sprite/scene.ts'
  ).build('createTwoFrameSpriteScene')
  // The second frame starts 100 ms in; the layer's own fields still draw the first.
  await editor.page.evaluate(
    (id) => window.openPencil?.getStore?.().setMotionPlayhead(id, 0.15),
    spriteId
  )
  await waitForSettledScene(editor.page)
  editor.canvas.assertNoErrors()
  expect(await editor.canvas.screenshotCanvasRegion(300, 300)).toMatchSnapshot(
    'sprite-playhead.png',
    {
      maxDiffPixelRatio: 0,
      threshold: 0
    }
  )
})
