import { expect, test, useEditorSetupWithClear } from '#tests/e2e/fixtures'
import { booleanScenesDriver } from '#tests/helpers/canvas/boolean/driver'
import { waitForSettledScene } from '#tests/helpers/canvas/page-scene'

const editor = useEditorSetupWithClear('/?test&no-chrome&no-rulers')
const scenes = booleanScenesDriver(() => editor.page)

async function expectCanvas(
  name: string,
  options?: { threshold: number },
  size?: { width: number; height: number }
) {
  editor.canvas.assertNoErrors()
  const buffer = await editor.canvas.screenshotCanvasRegion(size?.width, size?.height)
  expect(buffer).toMatchSnapshot(`${name}.png`, options)
}

test('boolean operations', async () => {
  await editor.page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not initialized')
    const pageId = store.state.currentPageId
    const operations = ['UNION', 'SUBTRACT', 'INTERSECT', 'EXCLUDE'] as const
    const colors = [
      { r: 0.23, g: 0.51, b: 0.96, a: 1 },
      { r: 0.96, g: 0.35, b: 0.35, a: 1 },
      { r: 0.08, g: 0.73, b: 0.73, a: 1 },
      { r: 0.58, g: 0.27, b: 0.95, a: 1 }
    ]

    for (const [index, operation] of operations.entries()) {
      const group = store.graph.createNode('BOOLEAN_OPERATION', pageId, {
        name: `${operation} visual`,
        x: 72 + index * 152,
        y: 92,
        width: 124,
        height: 104,
        booleanOperation: operation,
        fills: [{ type: 'SOLID', color: colors[index], visible: true, opacity: 1 }],
        strokes: [
          {
            type: 'SOLID',
            color: { r: 0.08, g: 0.1, b: 0.18, a: 0.32 },
            weight: 2,
            visible: true,
            opacity: 1,
            align: 'CENTER'
          }
        ]
      })
      store.graph.createNode('RECTANGLE', group.id, {
        name: `${operation} rectangle`,
        x: 0,
        y: 18,
        width: 82,
        height: 70,
        cornerRadius: 14
      })
      store.graph.createNode('ELLIPSE', group.id, {
        name: `${operation} ellipse`,
        x: 42,
        y: 0,
        width: 82,
        height: 104
      })
    }

    store.clearSelection()
    store.requestRender()
  })
  await editor.canvas.waitForRender()
  await expectCanvas('boolean-operations')
})

test('an operand with an image fill still shapes the boolean', async () => {
  await scenes.showImageOperand()
  await editor.canvas.waitForRender()
  await expectCanvas('boolean-image-operand')
})

test('boolean operation strokes keep their alignment and corner radius', async () => {
  await scenes.showStrokeAlignment()
  await editor.canvas.waitForRender()
  await expectCanvas('boolean-stroke-alignment')
})

test('boolean operation fills blend as the same fills on an ellipse', async () => {
  await scenes.showFillBlends()
  await editor.canvas.waitForRender()
  // A blend over a half-opacity grey ramp shifts the red less than the default threshold sees.
  await expectCanvas('boolean-fill-blends', { threshold: 0.1 })
})

test('a gradient spans the result of a boolean an operand edit widens', async () => {
  const cutterId = await scenes.showGradientRefit()
  await editor.page.evaluate((id) => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not initialized')
    store.updateNodeWithUndo(id, { cornerRadius: 60 }, 'Round cutter')
    store.clearSelection()
  }, cutterId)
  await waitForSettledScene(editor.page)
  // A gradient mapped to the stale box only shifts hues inside the shape, which the default
  // threshold and the whole canvas's pixel count both absorb.
  await expectCanvas('boolean-gradient-refit', { threshold: 0.1 }, { width: 320, height: 240 })
})

test('a boolean border follows its constraints as a row fills its frame', async () => {
  const rowId = await scenes.showFilledFrameRefit()
  await editor.page.evaluate((id) => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not initialized')
    store.updateNodeWithUndo(id, { width: 280, height: 160 }, 'Widen row')
    store.clearSelection()
  }, rowId)
  await waitForSettledScene(editor.page)
  await expectCanvas('boolean-filled-frame-refit', undefined, { width: 320, height: 240 })
})
