import { describe, expect, test } from 'bun:test'

import {
  cardAndRaisedFrame,
  INSTANCE_SCALE,
  scaledCards,
  shadow
} from '#fig-tests/helpers/bindings/scaled-shadow'
import { materializeDocument } from '#fig/document/materialize'

import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import { reconcileVariableBindings } from '@open-pencil/scene-graph/variables'
import { expectDefined } from '@open-pencil/test-support/assert'
import { guid } from '@open-pencil/test-support/fig/guid'

describe.each([
  { factor: 2, instanceWritesEffects: true },
  { factor: 2, instanceWritesEffects: false },
  { factor: 1, instanceWritesEffects: true },
  { factor: 1, instanceWritesEffects: false }
])(
  'a scaled instance of a $factor × variable shadow, own effects $instanceWritesEffects',
  (cards) => {
    test('takes its scale once, in its mode', () => {
      const { graph, sources } = materializeDocument(scaledCards(cards))
      reconcileVariableBindings(graph)
      const node = (sourceId: string) =>
        expectDefined(graph.getNode(expectDefined(sources.get(sourceId), sourceId)), sourceId)
      const raised = 10 * cards.factor

      expect(node('1:5').effects[0]).toMatchObject({ radius: 4 * cards.factor })
      expect(node('1:7').variableBindingScales).toEqual(
        cards.factor === 1
          ? {}
          : { 'effects/0/radius': cards.factor, 'effects/0/offsetY': cards.factor }
      )
      expect(node('1:7').effects[0]).toMatchObject({
        radius: raised * INSTANCE_SCALE,
        offset: { x: 0, y: raised * INSTANCE_SCALE }
      })
    })
  }
)

const OUTER_SCALE = 2
const NESTED_CARD = 21

/**
 * A 1.5× card without effects of its own inside a holder, the holder placed 2× in Raised mode,
 * and the holder instance overriding the card's shadow with the card's own scale saved into it.
 */
function overriddenNestedCard(): NodeChange[] {
  return [
    ...cardAndRaisedFrame(1),
    {
      guid: guid(20),
      type: 'SYMBOL',
      name: 'Holder',
      size: { x: 200, y: 120 },
      parentIndex: { guid: guid(2), position: 'c' }
    },
    {
      guid: guid(NESTED_CARD),
      type: 'INSTANCE',
      size: { x: 100 * INSTANCE_SCALE, y: 60 * INSTANCE_SCALE },
      parentIndex: { guid: guid(20), position: 'a' },
      symbolData: { symbolID: guid(5), uniformScaleFactor: INSTANCE_SCALE }
    },
    {
      guid: guid(22),
      type: 'INSTANCE',
      size: { x: 200 * OUTER_SCALE, y: 120 * OUTER_SCALE },
      parentIndex: { guid: guid(6), position: 'a' },
      symbolData: {
        symbolID: guid(20),
        uniformScaleFactor: OUTER_SCALE,
        symbolOverrides: [
          {
            guidPath: { guids: [guid(NESTED_CARD)] },
            effects: [shadow(INSTANCE_SCALE, 4 * INSTANCE_SCALE)]
          }
        ]
      }
    }
  ] as NodeChange[]
}

test('an outer override of a nested scaled card takes the nested scale once', () => {
  const { graph, sources } = materializeDocument(overriddenNestedCard())
  reconcileVariableBindings(graph)
  const outer = expectDefined(sources.get('1:22'), 'outer holder')
  const card = expectDefined(graph.getChildren(outer)[0], 'nested card')
  const raised = 10 * INSTANCE_SCALE * OUTER_SCALE

  expect(card.variableBindingScales).toEqual({})
  expect(card.effects[0]).toMatchObject({ radius: raised, offset: { x: 0, y: raised } })
})
