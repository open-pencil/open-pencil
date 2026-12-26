import { expect, test } from 'bun:test'

import { materializeDocument } from '@open-pencil/fig'
import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import { guid } from '@open-pencil/test-support/fig/guid'

const DOCUMENT = { sessionID: 0, localID: 0 }

test('layers are created under their records’ GUIDs, and copies in instances under their place’s', () => {
  const changes: NodeChange[] = [
    { guid: DOCUMENT, type: 'DOCUMENT' },
    {
      guid: guid(1),
      type: 'CANVAS',
      name: 'Design',
      parentIndex: { guid: DOCUMENT, position: '!' }
    },
    { guid: guid(2), type: 'SYMBOL', parentIndex: { guid: guid(1), position: '!' } },
    {
      guid: guid(3),
      type: 'TEXT',
      parentIndex: { guid: guid(2), position: '!' },
      textData: { characters: 'Label' }
    },
    {
      guid: guid(4),
      type: 'INSTANCE',
      parentIndex: { guid: guid(1), position: '"' },
      symbolData: { symbolID: guid(2) }
    }
  ]
  const { graph } = materializeDocument(changes)
  expect(graph.rootId).toBe('0:0')
  expect(graph.getPages().map((page) => page.id)).toEqual(['1:1'])
  expect(graph.getNode('1:2')?.type).toBe('COMPONENT')
  expect(graph.getNode('1:3')?.parentId).toBe('1:2')
  expect(graph.getNode('1:3')?.componentId).toBeNull()
  expect(graph.getNode('1:4')?.componentId).toBe('1:2')
  const [copy] = graph.getChildren('1:4')
  expect(copy.text).toBe('Label')
  expect(copy.id).toBe('I1:4;1:3')
})

test('copies in instances are named alike whichever pages are read', () => {
  const changes: NodeChange[] = [
    { guid: DOCUMENT, type: 'DOCUMENT' },
    {
      guid: guid(1),
      type: 'CANVAS',
      name: 'Components',
      parentIndex: { guid: DOCUMENT, position: '!' }
    },
    { guid: guid(2), type: 'SYMBOL', parentIndex: { guid: guid(1), position: '!' } },
    { guid: guid(5), type: 'FRAME', parentIndex: { guid: guid(2), position: '!' } },
    {
      guid: guid(3),
      type: 'TEXT',
      parentIndex: { guid: guid(5), position: '!' },
      textData: { characters: 'Label' }
    },
    { guid: guid(6), type: 'SYMBOL', parentIndex: { guid: guid(1), position: '"' } },
    {
      guid: guid(7),
      type: 'INSTANCE',
      parentIndex: { guid: guid(6), position: '!' },
      symbolData: { symbolID: guid(2) }
    },
    {
      guid: guid(10),
      type: 'CANVAS',
      name: 'Screens',
      parentIndex: { guid: DOCUMENT, position: '"' }
    },
    {
      guid: guid(11),
      type: 'INSTANCE',
      parentIndex: { guid: guid(10), position: '!' },
      symbolData: { symbolID: guid(2) }
    },
    {
      guid: guid(12),
      type: 'INSTANCE',
      parentIndex: { guid: guid(10), position: '"' },
      symbolData: { symbolID: guid(6) }
    }
  ]
  const copies = (graph: ReturnType<typeof materializeDocument>['graph']) =>
    ['1:11', '1:12'].map((id) => {
      const ids: string[] = []
      const visit = (parentId: string) => {
        for (const child of graph.getChildren(parentId)) {
          ids.push(child.id)
          visit(child.id)
        }
      }
      visit(id)
      return ids
    })
  const whole = copies(materializeDocument(changes).graph)
  expect(whole).toEqual([
    ['I1:11;1:5', 'I1:11;1:3'],
    ['I1:12;1:7', 'I1:12;1:7;1:5', 'I1:12;1:7;1:3']
  ])
  expect(copies(materializeDocument(changes, [], { pageIds: new Set(['1:10']) }).graph)).toEqual(
    whole
  )
})

test('ids the import mints skip the GUIDs of pages it has not read', () => {
  // The unread page's records sit where the import counts from, in session 0.
  const unread = [
    { sessionID: 0, localID: 1 },
    { sessionID: 0, localID: 2 },
    { sessionID: 0, localID: 3 },
    { sessionID: 0, localID: 4 }
  ]
  const changes: NodeChange[] = [
    { guid: guid(1), type: 'CANVAS', name: 'Design' },
    { guid: guid(2), type: 'SYMBOL', parentIndex: { guid: guid(1), position: '!' } },
    {
      guid: guid(3),
      type: 'TEXT',
      parentIndex: { guid: guid(2), position: '!' },
      textData: { characters: 'Label' }
    },
    {
      guid: guid(4),
      type: 'INSTANCE',
      parentIndex: { guid: guid(1), position: '"' },
      symbolData: { symbolID: guid(2) }
    },
    { guid: unread[0], type: 'CANVAS', name: 'Later' },
    ...unread.slice(1).map((id, index): NodeChange => ({
      guid: id,
      type: 'RECTANGLE',
      parentIndex: { guid: unread[0], position: String.fromCharCode(33 + index) }
    }))
  ]
  const { graph } = materializeDocument(changes, [], { pageIds: new Set(['1:1']) })
  expect(graph.getNode('0:1')?.name).toBe('Later')
  expect(graph.getChildren('1:4')).toHaveLength(1)
  for (const { localID } of unread.slice(1)) expect(graph.getNode(`0:${localID}`)).toBeUndefined()
})
