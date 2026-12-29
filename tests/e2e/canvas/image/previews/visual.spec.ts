import { expect, test, useEditorSetupWithClear } from '#tests/e2e/fixtures'
import type * as ImagePreviewScenes from '#tests/helpers/canvas/image-previews/scene'
import { imagePreviewState } from '#tests/helpers/canvas/image-previews/state'
import { pageScene, showView } from '#tests/helpers/canvas/page-scene'

const editor = useEditorSetupWithClear('/?test&no-chrome&no-rulers')
const scenes = pageScene<typeof ImagePreviewScenes>(
  () => editor.page,
  '/tests/helpers/canvas/image-previews/scene.ts'
)
const HALF_ZOOM = { zoom: 0.5, panX: 0, panY: 0 }

test('large-document previews preserve image fill modes and strokes across zoom', async () => {
  await showView(editor.page, HALF_ZOOM)
  await scenes.build('createImagePreviewScene')
  await expect
    .poll(async () => {
      const state = await imagePreviewState(editor.page)
      return state.enabled && state.idle && state.keys.some((key) => key.endsWith(':preview:256'))
    })
    .toBe(true)
  await editor.canvas.waitForRender()
  editor.canvas.assertNoErrors()
  expect(await editor.canvas.screenshotCanvasRegion()).toMatchSnapshot(
    'viewport-image-previews.png'
  )
  await editor.canvas.hover(200, 150)
  await editor.page.keyboard.down('Control')
  try {
    await editor.page.mouse.wheel(0, -10)
  } finally {
    await editor.page.keyboard.up('Control')
  }
  await expect
    .poll(async () =>
      (await imagePreviewState(editor.page)).keys.some((key) => key.endsWith(':preview:512'))
    )
    .toBe(true)
  const state = await imagePreviewState(editor.page)
  expect(state.weight).toBeLessThanOrEqual(128 * 1024 * 1024)
  expect(state.originals).toBe(129)
  editor.canvas.assertNoErrors()
})

test('a JPEG preview decoded at a reduced size keeps its Exif orientation', async () => {
  await showView(editor.page, HALF_ZOOM)
  await scenes.build('createRotatedJpegPreviewScene')
  await expect
    .poll(async () => {
      const state = await imagePreviewState(editor.page)
      return state.enabled && state.idle && state.keys.some((key) => key.endsWith(':preview:256'))
    })
    .toBe(true)
  await editor.canvas.waitForRender()
  editor.canvas.assertNoErrors()
  // Turned a quarter clockwise: teal and red across the top, yellow and blue below.
  expect(await editor.canvas.screenshotCanvasRegion()).toMatchSnapshot('rotated-jpeg-preview.png')
})

test('a few large images that compress well draw previews by their decoded size', async () => {
  await showView(editor.page, HALF_ZOOM)
  const hash = await scenes.build('createDecodedSizePreviewScene')
  await expect
    .poll(async () => {
      const state = await imagePreviewState(editor.page)
      return (
        state.enabled && state.idle && state.keys.some((key) => key.startsWith(`${hash}:preview:`))
      )
    })
    .toBe(true)
  const state = await imagePreviewState(editor.page)
  expect(state.keys.every((key) => key.includes(':preview:'))).toBe(true)
  expect(state.originals).toBe(5)
  expect(state.encodedBytes).toBeLessThan(32 * 1024 * 1024)
  await editor.canvas.waitForRender()
  editor.canvas.assertNoErrors()
  expect(await editor.canvas.screenshotCanvasRegion()).toMatchSnapshot('decoded-size-preview.png')
})
