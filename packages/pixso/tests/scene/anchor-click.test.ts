import { expect, test } from 'bun:test'

import { clickArchive } from '#pixso/scene/anchor/click.ts'
import type { Context } from '#pixso/scene/fixed-control.ts'
import type { PixsoLayer } from '#pixso/scene/wire.ts'

import { UNSET_GUID, guidToString } from '@open-pencil/kiwi/fig/guid'
import type { RuntimeMessage } from '@open-pencil/kiwi/schema-runtime'
import { SceneGraph } from '@open-pencil/scene-graph'

const sourceGuid = (localID: number, sessionID = 5) => ({ sessionID, localID })

function clickProof(historySession: number) {
  let next = 0
  const graph = new SceneGraph(() => `100:${++next}`)
  const page = graph.getPages()[0]
  const masterNode = graph.createNode('COMPONENT', page.id)
  const hoverNode = graph.createNode('COMPONENT', page.id)
  const destNode = graph.createNode('FRAME', page.id)
  const row = (
    n: number,
    kind: string,
    parent?: string,
    fields: RuntimeMessage = {}
  ): PixsoLayer => ({
    id: guidToString(sourceGuid(n)),
    parent,
    position: 'A',
    kind,
    raw: { guid: sourceGuid(n), ...fields }
  })
  const canvas = row(1, 'CANVAS')
  const hover = row(3, 'SYMBOL', canvas.id)
  const target = row(4, 'FRAME', canvas.id)
  const master = row(2, 'SYMBOL', canvas.id, {
    prototypeInteractions: [
      {
        id: sourceGuid(20),
        isDeleted: false,
        event: { interactionType: 'ON_HOVER' },
        actions: [
          {
            connectionType: 'INTERNAL_NODE',
            navigationType: 'SWAP_STATE',
            transitionNodeID: sourceGuid(3)
          }
        ]
      }
    ]
  })
  const click = (id: number, isDeleted: boolean, destination: ReturnType<typeof sourceGuid>) => {
    const action: RuntimeMessage = {
      connectionType: 'INTERNAL_NODE',
      navigationType: 'NAVIGATE',
      transitionType: 'INSTANT_TRANSITION',
      transitionResetVideoPosition: false,
      transitionNodeID: destination
    }
    if (isDeleted) action.transitionResetScrollPosition = true
    return {
      id: sourceGuid(id),
      isDeleted,
      event: { interactionType: 'ON_CLICK' },
      actions: [action]
    }
  }
  const live = click(23, false, sourceGuid(4))
  const root = {
    prototypeInteractions: [
      click(21, true, UNSET_GUID),
      { id: sourceGuid(20), isDeleted: true },
      click(22, true, sourceGuid(88, historySession)),
      live
    ]
  }
  const instance = row(5, 'INSTANCE', canvas.id, { prototypeInteractions: [live] })
  const ctx: Context = {
    graph,
    nodeIds: new Map([
      [master.id, masterNode.id],
      [hover.id, hoverNode.id],
      [target.id, destNode.id]
    ]),
    layers: new Map([canvas, master, hover, target, instance].map((layer) => [layer.id, layer])),
    children: new Map(),
    blobs: [],
    replacedPaints: new Set()
  }
  return { ctx, master, masterNode, instance, root, canvas, target }
}

test('validates historic clicks against the source session, not the generated FIG session', () => {
  const same = clickProof(5)
  expect(
    clickArchive(same.ctx, same.master, same.masterNode, same.instance, same.root)
  ).toBeUndefined()
  const different = clickProof(100)
  const result = clickArchive(
    different.ctx,
    different.master,
    different.masterNode,
    different.instance,
    different.root
  )
  expect(result?.live).toHaveLength(1)
  expect(result?.override.prototypeInteractions[2]).toMatchObject({
    isDeleted: true,
    actions: [{ transitionNodeID: sourceGuid(88, 100) }]
  })
})

test('does not walk beyond the verified canvas when checking a live destination', () => {
  const { ctx, master, masterNode, instance, root, canvas } = clickProof(9)
  Object.defineProperty(canvas, 'parent', {
    get() {
      throw new Error('The proof only owns the containing canvas')
    }
  })
  expect(clickArchive(ctx, master, masterNode, instance, root)?.live).toHaveLength(1)
})

test('rejects live click destinations that contain the instance', () => {
  const { ctx, master, masterNode, instance, root, target } = clickProof(9)
  instance.parent = target.id
  expect(clickArchive(ctx, master, masterNode, instance, root)).toBeUndefined()
})
