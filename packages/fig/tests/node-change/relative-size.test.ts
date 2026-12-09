import { describe, expect, test } from 'bun:test'

import { extractRelativeSizes, serializeRelativeSizes } from '#fig/node-change/relative-size'

import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import { createDefaultNode } from '@open-pencil/scene-graph/node-defaults'
import type { Vector } from '@open-pencil/scene-graph/primitives'

/** A record as a save writes it, at `size`, which Figma may have changed since. */
function saved(size: Vector): NodeChange {
  let id = 0
  const node = createDefaultNode(() => String(++id), 'RECTANGLE', {
    width: 400,
    height: 150,
    relativeWidth: { percent: 50, basis: 'PARENT' },
    relativeHeight: { percent: 25, basis: 'VIEWPORT' }
  })
  serializeRelativeSizes(node)
  return {
    size,
    pluginData: node.pluginData.map((entry) => ({
      pluginID: entry.pluginId,
      key: entry.key,
      value: entry.value
    }))
  }
}

describe('relative sizes in .fig records', () => {
  test('read back while the record keeps the size they laid out at', () => {
    expect(extractRelativeSizes(saved({ x: 400.004, y: 150 }))).toEqual({
      relativeWidth: { percent: 50, basis: 'PARENT' },
      relativeHeight: { percent: 25, basis: 'VIEWPORT' }
    })
  })

  test('an axis resized in Figma keeps its new size as its own', () => {
    expect(extractRelativeSizes(saved({ x: 320, y: 150 }))).toEqual({
      relativeWidth: null,
      relativeHeight: { percent: 25, basis: 'VIEWPORT' }
    })
  })

  test('a layer without one writes no plugin data', () => {
    const node = createDefaultNode(() => '1', 'RECTANGLE')
    serializeRelativeSizes(node)
    expect(node.pluginData).toEqual([])
  })
})
