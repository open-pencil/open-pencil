import type { Effect } from '@open-pencil/scene-graph'
import {
  createShaderEffect,
  shaderPresetKey,
  withShaderPaints
} from '@open-pencil/scene-graph/shaders'

import { expect, test, useEditorSetupWithClear } from '#tests/e2e/fixtures'
import { readScenePixels } from '#tests/helpers/canvas/pixels'

const editor = useEditorSetupWithClear('/?test&no-chrome&no-rulers')

const SHADOW: Effect = {
  type: 'DROP_SHADOW',
  color: { r: 0, g: 0, b: 0, a: 0.5 },
  offset: { x: 12, y: 12 },
  radius: 0,
  spread: 0,
  visible: true
}

test('a Shader effect draws its saved frame in place of the layer, its shadow still behind', async () => {
  const preset = { components: [{ type: 'WaveDistortion' }] }
  const { effect, shader } = createShaderEffect(preset)
  const effects = [SHADOW, effect]
  // A frame saved with the document at the layer's size, so none is drawn again.
  const saved = { ...shader, frame: { width: 160, height: 160, preset: shaderPresetKey(preset) } }
  const pluginData = withShaderPaints({ pluginData: [] }, [], [saved], effects)
  await editor.page.evaluate(
    async ({ image, effects, pluginData }) => {
      const store = window.openPencil?.getStore?.()
      if (!store) throw new Error('OpenPencil store not initialized')
      const canvas = new OffscreenCanvas(32, 32)
      const context = canvas.getContext('2d')
      if (!context) throw new Error('Cannot create frame fixture canvas')
      // An orange top half over a blue bottom half, unlike the red layer it stands in for.
      context.fillStyle = '#f97316'
      context.fillRect(0, 0, 32, 16)
      context.fillStyle = '#2563eb'
      context.fillRect(0, 16, 32, 16)
      const bytes = new Uint8Array(await (await canvas.convertToBlob()).arrayBuffer())
      store.graph.images.set(image, bytes)
      store.graph.createNode('RECTANGLE', store.state.currentPageId, {
        name: 'Card',
        x: 120,
        y: 120,
        width: 160,
        height: 160,
        fills: [{ type: 'SOLID', color: { r: 1, g: 0, b: 0, a: 1 }, visible: true, opacity: 1 }],
        effects,
        pluginData
      })
      store.clearSelection()
      store.requestRender()
    },
    { image: shader.image, effects, pluginData }
  )
  await editor.canvas.waitForRender()

  const [top, bottom, shadow] = await readScenePixels(editor.page, [
    { x: 200, y: 140 },
    { x: 200, y: 260 },
    { x: 285, y: 200 }
  ])
  expect(top.slice(0, 3)).toEqual([249, 115, 22])
  expect(bottom.slice(0, 3)).toEqual([37, 99, 235])
  // The shadow falls past the layer's right edge, darker than the white canvas.
  expect(shadow[0]).toBeLessThan(200)

  editor.canvas.assertNoErrors()
  expect(await editor.canvas.screenshotCanvasRegion()).toMatchSnapshot('shader-effect-frame.png')
})
