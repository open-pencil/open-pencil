import { readFileSync } from 'node:fs'

import { repoPath } from '@open-pencil/test-support/paths'

import { expect, test } from '#tests/e2e/fixtures'
import { CanvasHelper } from '#tests/helpers/canvas'
import { loadSceneFonts } from '#tests/helpers/canvas/page-scene'
import { mockFontsource } from '#tests/helpers/fonts/fontsource'

test('draws a token run with its swatch, and a tokens table by mode', async ({ page }) => {
  // The table's values are set in the spec's monospace face, which comes from Fontsource: the
  // file is served here, so the drawing never depends on the service or its latest release.
  await mockFontsource(page, [
    {
      family: 'Roboto Mono',
      subset: 'latin',
      data: readFileSync(repoPath('tests/fixtures/fonts/RobotoMono-Latin-wght.woff2')),
      format: 'woff2',
      axes: { wght: { min: 100, max: 700, default: 400 } }
    }
  ])
  await page.goto('/?test&no-chrome&no-rulers&navigation-benchmark')
  const canvas = new CanvasHelper(page)
  await canvas.waitForInit()
  const texts = await page.evaluate(async () => {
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
    return [...graph.getAllNodes()].filter((node) => node.type === 'TEXT').map((node) => node.id)
  })
  // The table's semibold header and monospace values are laid out again once their faces load.
  await loadSceneFonts(page, texts)
  expect(
    await page.evaluate((ids) => {
      const store = window.openPencil?.getStore?.()
      const renderer = store?.renderer
      return ids.map((id) => {
        const node = store?.graph.getNode(id)
        return node && renderer ? renderer.nodeFontReadiness(node) : null
      })
    }, texts)
  ).toEqual(texts.map(() => 'ready'))
  await page.evaluate(async () => {
    const hooks = window.openPencil?.test?.navigation
    if (!hooks) throw new Error('Navigation hooks unavailable')
    await hooks.waitForSettlement()
  })
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
      })
  )
  expect(await canvas.screenshotCanvasRegion()).toMatchSnapshot('spec-tokens.png')
})
