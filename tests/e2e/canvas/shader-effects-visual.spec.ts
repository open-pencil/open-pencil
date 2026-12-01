import { expect, test, useEditorSetupWithClear } from '#tests/e2e/fixtures'
import { pageScene, showView } from '#tests/helpers/canvas/page-scene'
import { readScenePixels } from '#tests/helpers/canvas/pixels'
import type * as ShaderEffectScenes from '#tests/helpers/canvas/shader-effects/scene'

const editor = useEditorSetupWithClear('/?test&no-chrome&no-rulers')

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
  expect(await editor.canvas.screenshotCanvasRegion()).toMatchSnapshot('shader-effect-frame.png')
})
