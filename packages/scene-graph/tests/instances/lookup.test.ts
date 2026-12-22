import { describe, expect, test } from 'bun:test'

import { SceneGraph } from '@open-pencil/scene-graph'
import {
  copySources,
  createInstance,
  findCopy,
  resolveCopyPath,
  swapInstanceComponent
} from '@open-pencil/scene-graph/instances'
import { expectDefined } from '@open-pencil/test-support/assert'

/**
 * A row component holding an instance of a cell, whose own badge, an instance of Old, the row
 * swapped to New; and an instance of the row.
 */
function rowWithSwappedBadge() {
  const graph = new SceneGraph()
  const pageId = graph.getPages()[0].id
  const oldBadge = graph.createNode('COMPONENT', pageId, { name: 'Old' })
  const newBadge = graph.createNode('COMPONENT', pageId, { name: 'New' })
  const cell = graph.createNode('COMPONENT', pageId, { name: 'Cell' })
  const badge = expectDefined(createInstance(graph, oldBadge.id, cell.id, { name: 'Badge' }))
  const row = graph.createNode('COMPONENT', pageId, { name: 'Row' })
  const cellInRow = expectDefined(createInstance(graph, cell.id, row.id, { name: 'Cell' }))
  const [badgeInRow] = graph.getChildren(cellInRow.id)
  swapInstanceComponent(graph, badgeInRow.id, newBadge.id)
  const instance = expectDefined(createInstance(graph, row.id, pageId))
  return { graph, badge, cell, cellInRow, instance }
}

describe('copy lookup', () => {
  test('follows a copy of a swapped layer back to the layer the swap replaced', () => {
    const { graph, badge, cellInRow, instance } = rowWithSwappedBadge()
    const cellCopy = expectDefined(findCopy(graph, instance, cellInRow.id))
    const [badgeCopy] = graph.getChildren(cellCopy.id)
    expect(copySources(graph, badgeCopy).has(badge.id)).toBe(true)
  })

  test('resolves a path through a nested instance to a layer its component swapped', () => {
    const { graph, badge, cellInRow, instance } = rowWithSwappedBadge()
    const found = expectDefined(resolveCopyPath(graph, instance, [cellInRow.id, badge.id]))
    expect(graph.getNode(expectDefined(found.componentId))?.name).not.toBe('Old')
  })

  test('resolves a path whose segments are copies named from the instance before them', () => {
    const { graph, cellInRow, instance } = rowWithSwappedBadge()
    const [badgeInRow] = graph.getChildren(cellInRow.id)
    const [cellCopy] = graph.getChildren(instance.id)
    const [badgeCopy] = graph.getChildren(cellCopy.id)
    const found = (path: string[]) => resolveCopyPath(graph, instance, path)?.id
    expect(found([cellInRow.id, badgeInRow.id])).toBe(badgeCopy.id)
    expect(found([badgeInRow.id])).toBe(badgeCopy.id)
  })
})
