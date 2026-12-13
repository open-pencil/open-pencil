import { expect, test } from 'bun:test'

import { figArchiveOf } from '#fig-tests/helpers/fig-fixtures'

import { createFigDocumentSession } from '@open-pencil/fig'
import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import { guid } from '@open-pencil/test-support/fig/guid'

test('loading an internal page keeps edited sibling order while inserting saved siblings', async () => {
  const records: NodeChange[] = [
    { guid: guid(1), type: 'DOCUMENT' },
    { guid: guid(2), type: 'CANVAS', parentIndex: { guid: guid(1), position: 'a' } },
    {
      guid: guid(3),
      type: 'CANVAS',
      internalOnly: true,
      parentIndex: { guid: guid(1), position: 'b' }
    }
  ]
  for (const [n, name] of ['A', 'B', 'C', 'D', 'E'].entries()) {
    records.push({
      guid: guid(n + 4),
      type: 'SYMBOL',
      name,
      parentIndex: { guid: guid(3), position: name }
    })
  }

  const session = createFigDocumentSession(await figArchiveOf(records))
  const { graph } = session
  const page = session.graphPageId('1:3')
  if (!page) throw new Error('Missing internal canvas')
  expect(session.loadComponents(['1:5', '1:7'])).toBe(true)
  expect(graph.getChildren(page).map((child) => child.name)).toEqual(['B', 'D'])

  const component = session.layerOf('1:7')
  if (!component) throw new Error('Missing component D')
  graph.insertChildAt(component, page, 0)
  const local = graph.createNode('RECTANGLE', page, { name: 'Local' })
  graph.insertChildAt(local.id, page, 1)

  session.loadPage('1:3')
  expect(graph.getChildren(page).map((child) => child.name)).toEqual([
    'A',
    'C',
    'D',
    'Local',
    'B',
    'E'
  ])
})
