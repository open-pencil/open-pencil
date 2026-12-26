import { expect, test } from 'bun:test'

import { nodeChangeToProps } from '#fig/node-change/index'
import { patchedRecord } from '#fig/record-patch/fields'

import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import { guid } from '@open-pencil/test-support/fig/guid'

const path = (...ids: number[]) => ({ guids: ids.map((id) => guid(id)) })

test("merges an instance's changed overrides by path, keeping the entries it did not change", () => {
  const instance = {
    guid: guid(1),
    type: 'INSTANCE',
    name: 'Lists',
    symbolData: {
      symbolID: guid(9),
      symbolOverrides: [
        { guidPath: path(2), size: { x: 10, y: 10 }, stackCounterSizing: 'FIXED' },
        { guidPath: path(3, 4), stackSpacing: 15 },
        { guidPath: path(5), visible: false }
      ]
    },
    derivedSymbolData: [{ guidPath: path(3), size: { x: 1, y: 1 } }]
  } as NodeChange

  const patched = patchedRecord(instance, {
    guid: guid(1),
    set: { name: 'Lists renamed' },
    unset: [],
    symbolOverrides: {
      entries: [
        { path: [guid(2)], set: { name: 'Lists renamed' }, unset: ['stackCounterSizing'] },
        { path: [guid(6)], set: { visible: false }, unset: [] }
      ],
      removed: [[guid(5)]]
    },
    derivedSymbolData: {
      entries: [{ path: [guid(3)], set: { size: { x: 2, y: 2 } }, unset: [] }],
      removed: []
    }
  })

  expect(patched).toEqual({
    ...instance,
    name: 'Lists renamed',
    symbolData: {
      symbolID: guid(9),
      symbolOverrides: [
        { guidPath: path(2), size: { x: 10, y: 10 }, name: 'Lists renamed' },
        { guidPath: path(3, 4), stackSpacing: 15 },
        { guidPath: path(6), visible: false }
      ]
    },
    derivedSymbolData: [{ guidPath: path(3), size: { x: 2, y: 2 } }]
  } as NodeChange)
})

test('a code layer whose fills were removed no longer shows the picture of its last render', () => {
  const layer: NodeChange = {
    guid: guid(1),
    type: 'CODE_INSTANCE',
    codeSnapshot: { paints: [{ type: 'SOLID', color: { r: 1, g: 0, b: 0, a: 1 } }] }
  }
  const unfilled = patchedRecord(layer, { guid: guid(1), set: {}, unset: ['fillPaints'] })
  expect(nodeChangeToProps(layer, []).fills).toHaveLength(1)
  expect(nodeChangeToProps(unfilled, []).fills).toEqual([])
})
