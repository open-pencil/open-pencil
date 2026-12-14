import { expect, test } from 'bun:test'

import { hover } from '#pixso/scene/fixed-control.ts'
import type { PixsoLayer } from '#pixso/scene/wire.ts'

import { SceneGraph } from '@open-pencil/scene-graph'

function hoverFixture() {
  const graph = new SceneGraph()
  const page = graph.addPage('Page')
  const target = graph.createNode('COMPONENT', page.id, { id: '7:3' })
  const id = { sessionID: 1, localID: 8 }
  const event = { interactionType: 'ON_HOVER', delayMs: 0 }
  const action = {
    transitionNodeID: { sessionID: 1, localID: 3 },
    connectionType: 'INTERNAL_NODE',
    navigationType: 'SWAP_STATE'
  }
  const interaction = {
    id,
    event: { interactionType: 'ON_HOVER' },
    actions: [action],
    isDeleted: false
  }
  const owner: PixsoLayer = {
    id: '1:2',
    parent: '1:1',
    position: '',
    kind: 'SYMBOL',
    raw: { prototypeInteractions: [interaction] }
  }
  const destination: PixsoLayer = {
    id: '1:3',
    parent: '1:1',
    position: '',
    kind: 'SYMBOL',
    raw: {}
  }
  const ctx = {
    graph,
    layers: new Map([[destination.id, destination]]),
    nodeIds: new Map([[destination.id, target.id]]),
    children: new Map(),
    blobs: [],
    replacedPaints: new Set<string>()
  }
  return { ctx, owner, destination, id, action, interaction, event }
}

test('remaps a same-set hover to the decoded component without changing its interaction ID', () => {
  const { ctx, owner, id, action } = hoverFixture()
  expect(hover(ctx, owner)).toEqual([
    {
      id,
      event: { interactionType: 'ON_HOVER' },
      actions: [{ ...action, transitionNodeID: { sessionID: 7, localID: 3 } }],
      isDeleted: false
    }
  ])
})

test('rejects hover destinations outside the set and incomplete default event payloads', () => {
  const { ctx, owner, destination, interaction, event } = hoverFixture()
  destination.parent = '1:4'
  expect(hover(ctx, owner)).toBeUndefined()
  destination.parent = owner.parent
  interaction.event = event
  expect(hover(ctx, owner)).toBeUndefined()
})
