import { expect, test, useEditorSetupWithClear } from '#tests/e2e/fixtures'

const editor = useEditorSetupWithClear('/?test&no-chrome&no-rulers&navigation-benchmark')

test('draws a token run with its swatch, and a tokens table by mode', async () => {
  await editor.page.evaluate(async () => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('Missing editor')
    const graph = store.graph
    const colors = graph.createCollection('Colors')
    const dark = graph.createMode(colors.id, 'Dark')
    if (!dark) throw new Error('Missing mode')
    const light = colors.defaultModeId
    const add = (name: string, a: [number, number, number], b: [number, number, number]) => {
      const variable = graph.createVariable(name, 'COLOR', colors.id)
      variable.valuesByMode[light] = { r: a[0], g: a[1], b: a[2], a: 1 }
      variable.valuesByMode[dark] = { r: b[0], g: b[1], b: b[2], a: 1 }
    }
    add('color/primary', [0.2, 0.4, 1], [0.5, 0.7, 1])
    add('color/danger', [0.86, 0.15, 0.15], [1, 0.4, 0.4])
    await store.placeSpecMarkdown(
      store.state.currentPageId,
      { x: 40, y: 40 },
      '## Colors\n\nButtons use :token{name="color/primary"}, errors :token{name="color/danger"}.\n\n::tokens{collection="Colors"}\n::\n'
    )
    store.clearSelection()
    store.requestRender()
  })
  // Text in faces the canvas has not loaded, such as the table's semibold header and monospace
  // values, is laid out once they load, so the drawing settles only after every face is ready.
  const textLayout = () =>
    editor.page.evaluate(() => {
      const store = window.openPencil?.getStore?.()
      if (!store) throw new Error('Missing editor')
      const renderer = store.renderer
      const texts = [...store.graph.getAllNodes()].filter((node) => node.type === 'TEXT')
      if (!renderer || texts.some((node) => renderer.nodeFontReadiness(node) !== 'ready'))
        return null
      return texts.map((node) => [node.width, node.height])
    })
  let settled: unknown = null
  await expect
    .poll(async () => {
      const previous = settled
      settled = await textLayout()
      return settled !== null && JSON.stringify(settled) === JSON.stringify(previous)
    })
    .toBe(true)
  await editor.page.evaluate(async () => {
    const hooks = window.openPencil?.test?.navigation
    if (!hooks) throw new Error('Navigation hooks unavailable')
    await hooks.waitForSettlement()
  })
  await editor.page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
      })
  )
  expect(await editor.canvas.screenshotCanvasRegion()).toMatchSnapshot('spec-tokens.png')
})
