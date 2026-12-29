import { describe, expect, test } from 'bun:test'

import {
  along,
  BAR_LENGTH,
  HUGGED_LENGTH,
  MERGED_OUTER_ID,
  MERGED_SWAPPING_ID,
  mergedSwapRecords,
  OUTER_ID,
  PILL_CONTENT_LENGTH,
  PILL_LENGTH,
  ROW_LENGTH,
  SAVED_LENGTH,
  swappedHugRecords,
  THICKNESS,
  type Direction,
  type SwappedHugScene,
  WRAPPER_ID
} from '#fig-tests/helpers/instance-overrides/swapped-hug/records'
import {
  chosenAndScaledScenes,
  filledInRowScene,
  inFrameScenes,
  outerOverrideScenes,
  ownBoundWidthScene,
  SCALED_BAR_OF_ROW_LENGTH,
  stretchNotFillingLengthScenes,
  swappedBarScenes
} from '#fig-tests/helpers/instance-overrides/swapped-hug/scenes'
import { interpretInstance } from '#fig/instance-overrides/interpret'

import { materializeDocument } from '@open-pencil/fig'
import type { SceneGraph } from '@open-pencil/scene-graph'
import { guid } from '@open-pencil/test-support/fig/guid'

const lengthAlong = (direction: Direction, size: { width: number; height: number }) =>
  direction === 'HORIZONTAL' ? size.width : size.height

function firstChildChain(graph: SceneGraph, id: string | undefined) {
  const chain = []
  let node = id === undefined ? undefined : graph.getNode(id)
  while (node) {
    node = graph.getChildren(node.id)[0]
    if (node) {
      chain.push(node)
    }
  }
  return chain
}

function lengthsBelowOuter(scene: Partial<SwappedHugScene>) {
  const direction = scene.direction ?? 'HORIZONTAL'
  const { graph, sources } = materializeDocument(swappedHugRecords(scene), [], {
    derivedBounds: true
  })
  const root = scene.wrapperOverrides ? WRAPPER_ID : OUTER_ID
  const swappedLayerAndBelow = firstChildChain(graph, sources.get(root)).slice(-3)
  return swappedLayerAndBelow.map((node) => ({
    type: node.type,
    length: Math.round(lengthAlong(direction, node) * 100) / 100,
    thickness: direction === 'HORIZONTAL' ? node.height : node.width
  }))
}

function swappedLayerSize(scene: Partial<SwappedHugScene>) {
  return interpretInstance(swappedHugRecords(scene), OUTER_ID).children[0]?.properties.size
}

describe.each(['HORIZONTAL', 'VERTICAL'] as const)(
  'a layer swapped for a component that hugs %s',
  (direction) => {
    test.each([
      ['saves only the swapped layer', false],
      ['also saves the scaled bar', true]
    ])('keeps its scaled bar at its own length when the outer instance %s', (_saves, saves) => {
      expect(lengthsBelowOuter({ direction, outerSavesBar: saves })).toEqual([
        { type: 'INSTANCE', length: HUGGED_LENGTH, thickness: THICKNESS },
        { type: 'INSTANCE', length: BAR_LENGTH, thickness: THICKNESS },
        { type: 'ROUNDED_RECTANGLE', length: BAR_LENGTH, thickness: THICKNESS }
      ])
    })

    test("takes the replacement's length, not the one laid out around the replaced component", () => {
      expect(swappedLayerSize({ direction })).toEqual(along(direction, HUGGED_LENGTH))
    })

    test('keeps its saved length where its own record fixes it', () => {
      const placed = { stackPrimarySizing: 'FIXED' } as const
      expect(swappedLayerSize({ direction, placed })).toEqual(along(direction, SAVED_LENGTH))
    })

    test('hugs when the fixed sizing in its record is a copy of the replaced component', () => {
      const fixed = { stackPrimarySizing: 'FIXED' } as const
      expect(swappedLayerSize({ direction, placed: fixed, replaced: fixed })).toEqual(
        along(direction, HUGGED_LENGTH)
      )
    })

    test('keeps its saved length when the replacement fixes it', () => {
      const replacement = { stackPrimarySizing: 'FIXED' } as const
      expect(swappedLayerSize({ direction, replacement })).toEqual(along(direction, SAVED_LENGTH))
    })

    test.each(['stretch', 'grow'] as const)(
      'keeps the length its parent fills by %s and scales its bar to it',
      (fill) => {
        const scene = filledInRowScene(direction, fill)
        expect(swappedLayerSize(scene)).toEqual(along(direction, ROW_LENGTH))
        const [layer, bar] = lengthsBelowOuter(scene)
        expect([layer?.length, bar?.length]).toEqual([ROW_LENGTH, SCALED_BAR_OF_ROW_LENGTH])
      }
    )

    test('takes the scaled length of the replacement when its record is scaled', () => {
      const scale = 2
      const placed = {
        symbolData: { symbolID: guid(30), uniformScaleFactor: scale },
        size: { x: SAVED_LENGTH * scale, y: THICKNESS * scale }
      }
      const size = swappedLayerSize({ placed, outerSavesLength: HUGGED_LENGTH * scale })
      expect(size).toEqual({ x: HUGGED_LENGTH * scale, y: THICKNESS * scale })
    })
  }
)

test('a layer swapped for a component without auto layout keeps its saved size', () => {
  const replacement = {
    stackMode: 'NONE',
    stackPrimarySizing: 'RESIZE_TO_FIT',
    stackCounterSizing: 'RESIZE_TO_FIT'
  } as const
  expect(swappedLayerSize({ replacement })).toEqual(along('HORIZONTAL', SAVED_LENGTH))
})

test('a layer swapped for a component that hugs its counter axis takes its thickness', () => {
  const replacement = {
    stackCounterSizing: 'RESIZE_TO_FIT',
    size: { x: HUGGED_LENGTH, y: 32 }
  } as const
  const placed = { stackPrimarySizing: 'FIXED' } as const
  expect(swappedLayerSize({ replacement, placed })).toEqual({ x: SAVED_LENGTH, y: 32 })
})

test.each(stretchNotFillingLengthScenes())(
  'a layer swapped for a hugging component stretched %s takes its length',
  (_case, scene) => {
    expect(swappedLayerSize(scene)).toEqual(along('HORIZONTAL', HUGGED_LENGTH))
  }
)

test('a layer swapped for a hugging component keeps the width its record binds to a variable', () => {
  expect(swappedLayerSize(ownBoundWidthScene())).toEqual(along('HORIZONTAL', SAVED_LENGTH))
})

test.each(outerOverrideScenes())(
  'a layer swapped for a hugging component by an outer instance that %s sizes its bar to match',
  (_case, scene, length, barLength) => {
    const [layer, bar] = lengthsBelowOuter(scene)
    expect([layer?.length, bar?.length]).toEqual([length, barLength])
  }
)

test.each(inFrameScenes())(
  'a layer swapped for a hugging component %s sizes itself and its bar by that frame',
  (_case, scene, length, barLength) => {
    const [layer, bar] = lengthsBelowOuter(scene)
    expect([layer?.length, bar?.length]).toEqual([length, barLength])
  }
)

test.each(chosenAndScaledScenes())(
  'a layer swapped for a hugging component %s sizes itself and its bar once',
  (_case, scene, length, barLength) => {
    const [layer, bar] = lengthsBelowOuter(scene)
    expect([layer?.length, bar?.length]).toEqual([length, barLength])
  }
)

test.each(swappedBarScenes())(
  'a bar the wrapping instance swaps inside a layer swapped by %s keeps its own layers in place',
  (_case, scene) => {
    expect(lengthsBelowOuter(scene).map(({ length }) => length)).toEqual([
      HUGGED_LENGTH,
      PILL_LENGTH,
      PILL_CONTENT_LENGTH
    ])
  }
)

test('an instance that swaps its own root for a hugging component hugs when read on its own', () => {
  const read = interpretInstance(mergedSwapRecords({ fixed: false }), MERGED_SWAPPING_ID)
  expect(read.properties.size).toEqual(along('HORIZONTAL', HUGGED_LENGTH))
})

test('a layer that swaps its own root keeps the length the swap fixes inside an outer instance', () => {
  expect(interpretInstance(mergedSwapRecords(), MERGED_OUTER_ID).properties.size).toEqual(
    along('HORIZONTAL', SAVED_LENGTH)
  )
})
