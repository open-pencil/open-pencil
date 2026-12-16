import { ISOMETRIC_FACES } from '@open-pencil/core/geometry'

import { expect, test, useEditorSetupWithClear } from '#tests/e2e/fixtures'

const editor = useEditorSetupWithClear('/?test&no-chrome&no-rulers')

test('skewed layers draw leaning, and clip and carry what they hold', async () => {
  await editor.page.evaluate((faces) => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('Missing editor')
    const page = store.state.currentPageId
    const solid = (r: number, g: number, b: number) => [
      { type: 'SOLID' as const, color: { r, g, b, a: 1 }, visible: true, opacity: 1 }
    ]
    const size = 160
    const rise = (size * Math.sqrt(3)) / 2
    const center = { x: 260, y: 300 }
    // Each face turns and leans about its own middle.
    const placed = (x: number, y: number) => ({
      x: center.x + x - size / 2,
      y: center.y + y - size / 2,
      width: size,
      height: size
    })
    store.graph.createNode('RECTANGLE', page, {
      ...placed(0, -size / 2),
      ...faces.top,
      fills: solid(0.55, 0.75, 1)
    })
    store.graph.createNode('RECTANGLE', page, {
      ...placed(-rise / 2, size / 4),
      ...faces.left,
      fills: solid(0.2, 0.45, 0.9)
    })
    store.graph.createNode('RECTANGLE', page, {
      ...placed(rise / 2, size / 4),
      ...faces.right,
      fills: solid(0.1, 0.25, 0.6)
    })

    const frame = store.graph.createNode('FRAME', page, {
      x: 520,
      y: 180,
      width: 240,
      height: 160,
      skew: -20,
      clipsContent: true,
      fills: solid(0.95, 0.95, 0.95)
    })
    store.graph.createNode('ELLIPSE', frame.id, {
      x: 160,
      y: 90,
      width: 140,
      height: 140,
      fills: solid(0.9, 0.3, 0.2)
    })
    store.graph.createNode('RECTANGLE', frame.id, {
      x: 24,
      y: 24,
      width: 80,
      height: 60,
      rotation: 15,
      skew: 25,
      cornerRadius: 12,
      fills: solid(0.1, 0.65, 0.35)
    })
    store.requestRender()
  }, ISOMETRIC_FACES)
  await editor.canvas.waitForRender()
  expect(await editor.canvas.screenshotCanvasRegion()).toMatchSnapshot('skewed-layers.png')
  editor.canvas.assertNoErrors()
})
