import { expect, test, useEditorSetupWithClear } from '#tests/e2e/fixtures'

const editor = useEditorSetupWithClear('/?test&no-chrome&no-rulers')

test('titles show their marks in the order chosen and leave the selected frame’s buttons room', async () => {
  await editor.page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not initialized')
    const pageId = store.state.currentPageId
    const frame = (name: string, x: number, y: number, width: number) =>
      store.graph.createNode('FRAME', pageId, { name, x, y, width, height: 80 }).id
    const wide = frame('Checkout', 60, 60, 260)
    const narrow = frame('A name cut short', 380, 60, 120)
    const component = store.graph.createNode('COMPONENT', pageId, {
      name: 'Button',
      x: 60,
      y: 220,
      width: 260,
      height: 80
    })
    const selected = frame('A selected frame with a long name', 380, 220, 220)
    store.setStatus([wide, narrow, component.id, selected], 'ready-for-dev')
    store.state.titleMarks = ['size', 'name', 'status']
    store.state.titleActions = { nodeId: selected, count: 3 }
    store.clearSelection()
    store.requestRender()
  })
  await editor.canvas.waitForRender()
  editor.canvas.assertNoErrors()
  const buffer = await editor.canvas.screenshotCanvasRegion()
  expect(buffer).toMatchSnapshot('title-marks.png', { maxDiffPixelRatio: 0, threshold: 0 })
})
