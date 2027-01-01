import { afterAll, expect, test } from 'bun:test'

import { generate, removeApp, render } from '#dom-css-tests/export/components/sfc'

import { SceneGraph, type StyleRun } from '@open-pencil/scene-graph'

afterAll(removeApp)

const bold = { fontWeight: 700 }
const italic = { italic: true }

test.each<[string, string, StyleRun[]]>([
  ['line breaks, tabs, and repeated spaces', '  Name:\tAda\n\nRole:  lead }}\n', []],
  [
    'a line break between styled runs',
    'One\nTwo',
    [
      { start: 0, length: 3, style: bold },
      { start: 4, length: 3, style: italic }
    ]
  ],
  ['a styled space', 'One Two', [{ start: 3, length: 1, style: italic }]]
])('a Vue component keeps %s of a text', async (_, text, styleRuns) => {
  const graph = new SceneGraph()
  const set = graph.createNode('COMPONENT', graph.getPages()[0].id, { name: 'Note' })
  graph.createNode('TEXT', set.id, { name: 'Body', text, styleRuns })
  const { component } = await generate({ graph, set })
  const html = await render(component)
  expect(html.replace(/<[^>]*>/g, '')).toBe(text)
})
