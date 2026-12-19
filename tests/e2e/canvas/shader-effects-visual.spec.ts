import { expect, test, useEditorSetupWithClear } from '#tests/e2e/fixtures'
import { pageScene, showView, waitForSettledScene } from '#tests/helpers/canvas/page-scene'
import { readScenePixels } from '#tests/helpers/canvas/pixels'
import { shaderEffectsDriver } from '#tests/helpers/canvas/shader-effects/driver'
import type * as ShaderEffectScenes from '#tests/helpers/canvas/shader-effects/scene'

const editor = useEditorSetupWithClear('/?test&no-chrome&no-rulers')
const frames = shaderEffectsDriver(() => editor.page)

test('a Shader effect draws its saved frame in place of the layer, its shadow still behind', async () => {
  await showView(editor.page, { zoom: 1, panX: 0, panY: 0 })
  const probes = await pageScene<typeof ShaderEffectScenes>(
    () => editor.page,
    '/tests/helpers/canvas/shader-effects/scene.ts'
  ).build('createShaderEffectCardScene')

  const [top, bottom, shadow] = await readScenePixels(editor.page, [
    probes.top,
    probes.bottom,
    probes.shadow
  ])
  expect(top.slice(0, 3)).toEqual([249, 115, 22])
  expect(bottom.slice(0, 3)).toEqual([37, 99, 235])
  // The shadow falls past the layer's right edge, darker than the white canvas.
  expect(shadow[0]).toBeLessThan(200)

  editor.canvas.assertNoErrors()
  expect(await editor.canvas.screenshotCanvasRegion(300, 300)).toMatchSnapshot(
    'shader-effect-frame.png'
  )
})

test('a Shader effect the editor draws on a group shows only where its children are', async () => {
  await showView(editor.page, { zoom: 1, panX: 0, panY: 0 })
  // Every frame comes out solid green, so where it shows is what the editor kept of it.
  await frames.drawSolidFrames('#16a34a')
  const probes = await pageScene<typeof ShaderEffectScenes>(
    () => editor.page,
    '/tests/helpers/canvas/shader-effects/scene.ts'
  ).build('createShaderEffectGroupScene')
  await frames.settle()
  await waitForSettledScene(editor.page)

  const [left, right, gap, corner, canvas] = await readScenePixels(editor.page, [
    probes.left,
    probes.right,
    probes.gap,
    probes.corner,
    probes.canvas
  ])
  expect(left.slice(0, 3)).toEqual([22, 163, 74])
  expect(right.slice(0, 3)).toEqual([22, 163, 74])
  // Figma clips a Shader effect to the layer's shape: a group's is its children's.
  expect(gap).toEqual(canvas)
  expect(corner).toEqual(canvas)

  editor.canvas.assertNoErrors()
  expect(await editor.canvas.screenshotCanvasRegion(340, 220)).toMatchSnapshot(
    'shader-effect-group.png'
  )
})

test('a layer sharing a playing shader’s image stays still, and goes still when it stops', async () => {
  const STILL = [249, 115, 22]
  const LIVE = [34, 211, 238]
  await showView(editor.page, { zoom: 1, panX: 0, panY: 0 })
  const { hash, first, second, probes } = await pageScene<typeof ShaderEffectScenes>(
    () => editor.page,
    '/tests/helpers/canvas/shader-effects/scene.ts'
  ).build('createSharedImageScene')
  const shown = async () =>
    (await readScenePixels(editor.page, probes)).map((pixel) => pixel.slice(0, 3))

  await frames.playLive(hash, '#22d3ee', [first])
  await waitForSettledScene(editor.page)
  expect(await shown()).toEqual([LIVE, STILL])
  expect(await editor.canvas.screenshotCanvasRegion(320, 180)).toMatchSnapshot(
    'shader-shared-image.png'
  )

  await frames.playLive(hash, '#22d3ee', [first, second])
  await waitForSettledScene(editor.page)
  expect(await shown()).toEqual([LIVE, LIVE])
  await frames.keepLiveOn(hash, [second])
  await waitForSettledScene(editor.page)
  expect(await shown()).toEqual([STILL, LIVE])
  editor.canvas.assertNoErrors()
})
