import { expect, test } from 'bun:test'

import { open } from '#core-tests/helpers/fig/archive'

import { exportFigFile, parseFigFile } from '@open-pencil/core/io/formats/fig'
import { SceneGraph } from '@open-pencil/scene-graph'
import type { OverlaySettings } from '@open-pencil/scene-graph/interactions'
import { layerNamed } from '@open-pencil/test-support/traversal'

const sheet: OverlaySettings = {
  position: 'BOTTOM_CENTER',
  closesOutside: true,
  background: { r: 0, g: 0, b: 0, a: 0.25 }
}

test('how screens scroll, open over others, and start flows comes back from a saved file', async () => {
  const graph = new SceneGraph()
  const page = graph.getPages()[0]
  const feed = graph.createNode('FRAME', page.id, {
    name: 'Feed',
    scrollDirection: 'VERTICAL',
    flowStart: { name: 'Onboarding', description: 'From the feed', order: '!' }
  })
  graph.createNode('RECTANGLE', feed.id, { name: 'Tabs', scrollBehavior: 'FIXED' })
  graph.createNode('RECTANGLE', feed.id, { name: 'Header', scrollBehavior: 'STICKY' })
  const menu = graph.createNode('COMPONENT', page.id, {
    name: 'Menu',
    scrollDirection: 'BOTH',
    overlay: sheet
  })
  graph.createInstance(menu.id, page.id, { name: 'Open menu' })

  const saved = await parseFigFile((await exportFigFile(graph)).slice().buffer)
  const layer = (name: string) => layerNamed(saved, name)
  expect(layer('Feed')).toMatchObject({
    scrollDirection: 'VERTICAL',
    overlay: null,
    flowStart: { name: 'Onboarding', description: 'From the feed', order: '!' }
  })
  expect(layer('Tabs').scrollBehavior).toBe('FIXED')
  expect(layer('Header').scrollBehavior).toBe('STICKY')
  for (const name of ['Menu', 'Open menu'])
    expect(layer(name)).toMatchObject({ scrollDirection: 'BOTH', overlay: sheet })
})

test('an edited setting replaces the one the file saved', async () => {
  const graph = new SceneGraph()
  const page = graph.getPages()[0]
  graph.createNode('FRAME', page.id, {
    name: 'Menu',
    scrollDirection: 'VERTICAL',
    overlay: sheet,
    flowStart: { name: 'Flow 1', description: '', order: '!' }
  })
  const first = await open(await exportFigFile(graph))
  const menu = layerNamed(first, 'Menu')
  const copy = first.cloneTree(menu.id, first.getPages()[0].id)
  expect(copy?.flowStart).toBeNull()
  first.updateNode(menu.id, { scrollDirection: 'NONE', overlay: null, flowStart: null })
  const saved = await parseFigFile((await exportFigFile(first)).slice().buffer)
  expect(layerNamed(saved, 'Menu')).toMatchObject({
    scrollDirection: 'NONE',
    overlay: null,
    flowStart: null
  })
})
