import { describe, expect, test } from 'bun:test'

import { figArchiveOf } from '#fig-tests/helpers/fig-fixtures'

import { createFigDocumentSession } from '@open-pencil/fig'
import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import { guid } from '@open-pencil/test-support/fig/guid'

const records: NodeChange[] = [
  { guid: guid(0), type: 'DOCUMENT' },
  { guid: guid(1), type: 'CANVAS', parentIndex: { guid: guid(0), position: '!' } },
  { guid: guid(2), type: 'CANVAS', parentIndex: { guid: guid(0), position: '"' } },
  { guid: guid(3), type: 'SYMBOL', name: 'Button', parentIndex: { guid: guid(1), position: '!' } },
  {
    guid: guid(4),
    type: 'TEXT',
    name: 'Label',
    parentIndex: { guid: guid(3), position: '!' },
    textData: { characters: 'Go' }
  },
  {
    guid: guid(5),
    type: 'INSTANCE',
    parentIndex: { guid: guid(2), position: '!' },
    symbolData: { symbolID: guid(3) }
  }
]

/**
 * Loads the component's page, deletes the component as a bare graph edit (as nothing kept it for
 * instances on an unloaded page), then loads the page using it.
 */
async function loadAfterDeletingTheComponent(resumed: boolean) {
  const bytes = await figArchiveOf(records)
  const opened = createFigDocumentSession(bytes)
  opened.loadPage('1:1')
  const componentId = opened.layerOf('1:3') ?? ''
  opened.graph.deleteNode(componentId)
  const session = resumed
    ? createFigDocumentSession(bytes, {}, { graph: opened.graph, checkpoint: opened.checkpoint() })
    : opened
  session.loadPage('1:2')
  const { graph } = session
  const [instance] = graph.getChildren(session.graphPageId('1:2') ?? '')
  const component = graph.getNode(componentId)
  return {
    componentId,
    instance,
    labels: graph.getChildren(instance.id).map((node) => node.text),
    componentPage: graph.getChildren(session.graphPageId('1:1') ?? ''),
    component,
    componentParent: component?.parentId ? graph.getNode(component.parentId) : undefined,
    firstPage: session.graphPageId('1:1')
  }
}

describe.each([
  ['live', false],
  ['resumed', true]
])('a %s session after a main component is deleted', (_, resumed) => {
  test('builds it on the internal page for the instances a later page places', async () => {
    const { componentId, instance, labels, componentPage, component, componentParent, firstPage } =
      await loadAfterDeletingTheComponent(resumed)
    expect(instance.type).toBe('INSTANCE')
    expect(instance.componentId).toBe(componentId)
    expect(labels).toEqual(['Go'])
    expect(componentPage).toEqual([])
    expect(componentParent?.internalOnly).toBe(true)
    expect(component?.deletedFrom).toEqual(firstPage ? [firstPage] : [])
  })
})
