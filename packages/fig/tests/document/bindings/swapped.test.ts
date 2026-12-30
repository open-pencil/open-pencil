import { describe, expect, test } from 'bun:test'

import {
  CHILD_WIDTH,
  MARGIN,
  STALE_WIDE_WIDTH,
  STRETCHED_WIDTH,
  swappedDocument,
  WIDE,
  WIDE_WIDTH,
  type Swap
} from '#fig-tests/helpers/bindings/swapped-width'

import { materializeDocument } from '@open-pencil/fig'
import { guidToString } from '@open-pencil/kiwi/fig/guid'

const roundedFloat = (value: number) => Math.round(value * 1e6) / 1e6

function swappedLayer(swap: Swap, wideSavedWidth: number) {
  const { graph } = materializeDocument(swappedDocument(swap, wideSavedWidth), [], {
    derivedBounds: true
  })
  const outer = [...graph.getAllNodes()].find((node) => node.name === 'Outer')
  const layer = outer && graph.getNode(outer.childIds[0])
  const children = (layer?.childIds ?? []).flatMap((id) => {
    const child = graph.getNode(id)
    if (!child) {
      return []
    }
    const box = { x: roundedFloat(child.x), width: roundedFloat(child.width), flipX: child.flipX }
    return [[child.name, box]]
  })
  return { layer, children: Object.fromEntries(children) }
}

const PLACED_FOR_BOUND_WIDTH = {
  STRETCH: { x: 60, width: STRETCHED_WIDTH, flipX: false },
  CENTER: { x: 40, width: CHILD_WIDTH, flipX: false },
  SCALE: { x: 13, width: 7, flipX: false },
  MAX: { x: WIDE_WIDTH - MARGIN - CHILD_WIDTH, width: CHILD_WIDTH, flipX: false }
}

describe.each(['override', 'property'] as const)('a layer swapped by an outer %s', (swap) => {
  test("sizes from the replacement's bound width", () => {
    const { layer } = swappedLayer(swap, WIDE_WIDTH)
    expect(layer?.width).toBe(WIDE_WIDTH)
    expect(layer?.boundVariables.width).toBe(guidToString(WIDE))
  })

  test('keeps the children where the replacement saved at its bound width has them', () => {
    expect(swappedLayer(swap, WIDE_WIDTH).children).toEqual(PLACED_FOR_BOUND_WIDTH)
  })

  test('places the children by their constraints when the bound width is not the saved one', () => {
    expect(swappedLayer(swap, STALE_WIDE_WIDTH).children).toEqual({
      ...PLACED_FOR_BOUND_WIDTH,
      STRETCH: { x: 34, width: STRETCHED_WIDTH + WIDE_WIDTH - STALE_WIDE_WIDTH, flipX: false }
    })
  })
})
