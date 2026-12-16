import { expect, test, useEditorSetupWithClear } from '#tests/e2e/fixtures'
import { waitForSettledScene } from '#tests/helpers/canvas/page-scene'

const editor = useEditorSetupWithClear('/?test&no-chrome&no-rulers')

test('draws an instance’s text on its path after its component’s words change', async () => {
  const placed = await editor.page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('Missing editor')
    const { graph } = store
    const page = store.state.currentPageId
    const size = { width: 220, height: 100 }
    const component = graph.createNode('COMPONENT', page, { x: 20, y: 20, ...size, fills: [] })
    const stroke = {
      type: 'SOLID' as const,
      color: { r: 0.9, g: 0.2, b: 0.2, a: 1 },
      weight: 1,
      opacity: 1,
      visible: true,
      align: 'OUTSIDE' as const
    }
    const main = graph.createNode('TEXT', component.id, {
      ...size,
      text: 'Arc',
      fontFamily: 'Inter',
      fontWeight: 400,
      italic: false,
      fontSize: 24,
      textAutoResize: 'NONE',
      strokes: [stroke],
      strokeWeight: 1,
      textPathBox: { x: 0, y: 0, ...size },
      textPathData: {
        network: {
          vertices: [
            { x: 0, y: 95 },
            { x: 220, y: 95 }
          ],
          segments: [
            { start: 0, end: 1, tangentStart: { x: 60, y: -90 }, tangentEnd: { x: -60, y: -90 } }
          ],
          regions: []
        },
        normalizedSize: { x: 220, y: 100 },
        tValue: 0,
        forward: true
      },
      derivedTextGlyphs: [
        { commandsBlob: new Uint8Array(4), x: 10, y: 82, fontSize: 24, rotation: -0.9 },
        { commandsBlob: new Uint8Array(4), x: 24, y: 66, fontSize: 24, rotation: -0.8 }
      ]
    })
    const instance = graph.createInstance(component.id, page, { x: 20, y: 140 })
    const [copy] = instance ? graph.getChildren(instance.id) : []
    if (!copy) throw new Error('Missing instance text')
    store.updateNodeWithUndo(copy.id, { strokes: [{ ...stroke, weight: 4 }], strokeWeight: 4 })
    store.updateNodeWithUndo(main.id, { text: 'Text along a curve' })
    store.flushComponentSync()
    store.clearSelection()
    store.requestRender()
    const text = graph.getNode(copy.id)
    return { text: text?.text, weight: text?.strokeWeight, onPath: text?.textPathData !== null }
  })
  expect(placed).toEqual({ text: 'Text along a curve', weight: 4, onPath: true })
  await waitForSettledScene(editor.page)
  editor.canvas.assertNoErrors()
  expect(await editor.canvas.screenshotCanvasRegion(260, 260)).toMatchSnapshot(
    'text-path-instance.png'
  )
})
