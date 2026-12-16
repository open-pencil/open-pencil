import { describe, expect, test } from 'bun:test'

import {
  boundNestedScaledText,
  NESTED_SCALE_MODE,
  NESTED_SCALE_OUTER,
  NESTED_SCALE_VARIABLE,
  type NestedBindingPlacement as Placement
} from '#fig-tests/helpers/instance-overrides/nested-scale'
import { materializeDocument } from '#fig/document/materialize'

import { guidToString } from '@open-pencil/kiwi/fig/guid'
import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { scaledAtFloat32, scaledThroughFloat32 } from '@open-pencil/scene-graph/scaling'
import { bindingScaleFactors, reconcileVariableBindings } from '@open-pencil/scene-graph/variables'
import { expectDefined } from '@open-pencil/test-support/assert'

const INNER = Math.fround(1.2)
const OUTER = Math.fround(1.3)
const SIZE = 10
/** A size one rounding against the product of the scales gives differently. */
const NEXT_SIZE = 12

function placedText(placement: Placement | null): { graph: SceneGraph; text: () => SceneNode } {
  const { graph, sources } = materializeDocument(boundNestedScaledText(placement, SIZE), [
    new Uint8Array([0])
  ])
  const outer = expectDefined(sources.get(guidToString(NESTED_SCALE_OUTER)))
  const inner = expectDefined(graph.getChildren(outer)[0])
  const id = expectDefined(graph.getChildren(inner.id)[0]).id
  return { graph, text: () => expectDefined(graph.getNode(id)) }
}

/** What Figma shows for a font size of `size` bound where `placement` says (read from Figma). */
function figmaSize(placement: Placement, size: number): number {
  return placement === 'outer override'
    ? scaledAtFloat32(size, OUTER)
    : scaledThroughFloat32(size, [INNER, OUTER])
}

describe('a font size bound inside nested scaled instances', () => {
  test('takes each instance scale in turn, innermost first, as the unbound size does', () => {
    const unbound = placedText(null).text().fontSize
    const { text } = placedText('component')

    expect(text().fontSize).toBe(15.59999942779541)
    expect(text().fontSize).toBe(unbound)
  })

  test('keeps the glyphs and layout Figma saved', () => {
    const { text } = placedText('component')

    expect(text().derivedTextGlyphs?.[0]?.fontSize).toBe(text().fontSize)
    expect(text().derivedLayout).not.toBeNull()
  })

  test.each(['component', 'inner override', 'outer override'] as const)(
    'declared in the %s takes the scales of the declaring instance and those outside it',
    (placement) => {
      const { graph, text } = placedText(placement)
      const factors = bindingScaleFactors(graph, text(), 'fontSize')
      const levels = factors.reduce((product, factor) => product * factor, 1)

      expect(Math.fround((text().variableBindingScales.fontSize ?? 1) / levels)).toBe(1)
      expect(text().fontSize).toBe(figmaSize(placement, SIZE))
    }
  )

  test.each(['component', 'inner override', 'outer override'] as const)(
    'declared in the %s takes a new value the same way',
    (placement) => {
      const { graph, text } = placedText(placement)
      const variable = expectDefined(graph.variables.get(guidToString(NESTED_SCALE_VARIABLE)))
      variable.valuesByMode = {
        ...variable.valuesByMode,
        [guidToString(NESTED_SCALE_MODE)]: NEXT_SIZE
      }

      reconcileVariableBindings(graph)

      expect(text().fontSize).toBe(figmaSize(placement, NEXT_SIZE))
    }
  )
})
