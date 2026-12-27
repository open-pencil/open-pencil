import { expect, test } from 'bun:test'

import { FigmaAPI } from '@open-pencil/core/figma-api'
import { OpenPencilAPI } from '@open-pencil/core/openpencil-api'
import { SceneGraph } from '@open-pencil/scene-graph'

test('a spec placed without a corner goes to the right of the page’s content, level with it', async () => {
  const graph = new SceneGraph()
  const figma = new FigmaAPI(graph)
  const frame = figma.createFrame()
  frame.x = 40
  frame.y = 60
  frame.resize(300, 200)
  const spec = await new OpenPencilAPI(figma).createSpec('# Plan\n')
  expect([spec.x, spec.y]).toEqual([440, 60])
})

test('a spec on an empty page, or with a corner, goes where it is told', async () => {
  const graph = new SceneGraph()
  const openpencil = new OpenPencilAPI(new FigmaAPI(graph))
  const first = await openpencil.createSpec('# First\n')
  expect([first.x, first.y]).toEqual([0, 0])
  const placed = await openpencil.createSpec('# Second\n', { x: 10, y: 20 })
  expect([placed.x, placed.y]).toEqual([10, 20])
})
