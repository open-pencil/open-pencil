import { expect, test } from 'bun:test'

import { framedAliasText, nestedAliasText } from '#fig-tests/helpers/bindings/alias-modes'
import { NESTED_SCALE_OUTER } from '#fig-tests/helpers/instance-overrides/nested-scale'
import { materializeDocument } from '#fig/document/materialize'

import { guidToString } from '@open-pencil/kiwi/fig/guid'
import { expectDefined } from '@open-pencil/test-support/assert'

test('a bound size takes the mode a frame selects for the collection its alias names', () => {
  const { graph, sources } = materializeDocument(framedAliasText())

  expect(graph.getNode(expectDefined(sources.get('1:3')))?.fontSize).toBe(24)
})

test('a bound size in an instance takes the mode the instance selects for its alias', () => {
  const { graph, sources } = materializeDocument(nestedAliasText())
  const placed = expectDefined(sources.get(guidToString(NESTED_SCALE_OUTER)))
  const inner = expectDefined(graph.getChildren(placed)[0])
  const label = expectDefined(graph.getChildren(inner.id)[0])

  expect(label.fontSize).toBe(24)
})
