import { expect, test } from 'bun:test'

import {
  NESTED_SCALE_OUTER,
  nestedScaledText
} from '#fig-tests/helpers/instance-overrides/nested-scale'
import { materializeDocument } from '#fig/document/materialize'
import { pick } from 'es-toolkit/object'

import { guidToString } from '@open-pencil/kiwi/fig/guid'
import { expectDefined } from '@open-pencil/test-support/assert'

// Figma's values, read through its Plugin API: it multiplies at float32 at each instance level,
// innermost first, which rounding the whole product once misses for the letter spacing.
test("a text in nested scaled instances takes Figma's float32 lengths, one level at a time", () => {
  const records = nestedScaledText({ fontSize: 12, letterSpacing: 1.1, lineHeight: 18 }, 1.37, 1.6)
  const { graph, sources } = materializeDocument(records)
  const outer = expectDefined(sources.get(guidToString(NESTED_SCALE_OUTER)))
  const [inner] = graph.getChildren(outer)
  const [text] = graph.getChildren(expectDefined(inner).id)

  expect(pick(expectDefined(text), ['fontSize', 'letterSpacing', 'lineHeight'])).toEqual({
    fontSize: 26.304000854492188,
    letterSpacing: { unit: 'PIXELS', value: 2.4112002849578857 },
    lineHeight: { unit: 'PIXELS', value: 39.45600128173828 }
  })
})
