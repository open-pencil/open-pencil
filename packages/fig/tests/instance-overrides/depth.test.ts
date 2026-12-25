import { describe, expect, test } from 'bun:test'

import { DOCUMENT, PAGE, instance, record } from '#fig-tests/helpers/component-loops'
import { materializeDocument } from '#fig/document/materialize'
import { MAX_LAYER_DEPTH } from '#fig/instance-overrides/types'

import type { NodeChange } from '@open-pencil/kiwi/fig/codec'

const FIRST = 100

/** A page holding a chain of `depth` frames, each the parent of the next. */
function nestedFrames(depth: number): NodeChange[] {
  const frames = Array.from({ length: depth }, (_, at) =>
    record(FIRST + at, 'FRAME', at === 0 ? PAGE : FIRST + at - 1, '!')
  )
  return [
    record(DOCUMENT, 'DOCUMENT', undefined, ''),
    record(PAGE, 'CANVAS', DOCUMENT, '!'),
    ...frames
  ]
}

/** `count` components on a page, each holding an instance of the next, the last of the first. */
function componentChain(count: number): NodeChange[] {
  const component = (at: number) => FIRST + 2 * (at % count)
  const records = Array.from({ length: count }, (_, at) => [
    record(component(at), 'SYMBOL', PAGE, '!'),
    instance(component(at) + 1, component(at), '!', component(at + 1))
  ]).flat()
  return [
    record(DOCUMENT, 'DOCUMENT', undefined, ''),
    record(PAGE, 'CANVAS', DOCUMENT, '!'),
    ...records
  ]
}

const framesRead = (changes: NodeChange[]) =>
  [...materializeDocument(changes).graph.nodes.values()].filter((node) =>
    node.name.startsWith('FRAME ')
  ).length

const TOO_DEEP = `Layers nest more than ${MAX_LAYER_DEPTH} levels deep`

describe('layers nested past what the reader follows', () => {
  test('reads frames nested to the limit', () => {
    expect(framesRead(nestedFrames(MAX_LAYER_DEPTH))).toBe(MAX_LAYER_DEPTH)
  })

  test('refuses frames nested past the limit before walking them', () => {
    expect(() => framesRead(nestedFrames(MAX_LAYER_DEPTH + 1))).toThrow(TOO_DEEP)
    // Counted from the page, as fragments without the document record are read.
    const withoutDocument = nestedFrames(MAX_LAYER_DEPTH + 1).filter(
      (record) => record.type !== 'DOCUMENT'
    )
    expect(() => framesRead(withoutDocument)).toThrow(TOO_DEEP)
    // A damaged file can chain pages too, listed deepest first.
    const pages = Array.from({ length: 20_000 }, (_, at) =>
      record(FIRST + at, 'CANVAS', at === 0 ? DOCUMENT : FIRST + at - 1, '!')
    ).toReversed()
    expect(() =>
      materializeDocument([record(DOCUMENT, 'DOCUMENT', undefined, ''), ...pages])
    ).toThrow(TOO_DEEP)
    // Or hang a chain below a parent cycle, which no page reaches.
    const belowCycle = Array.from({ length: 20_000 }, (_, at) =>
      record(FIRST + at, 'FRAME', at === 0 ? FIRST : FIRST + at - 1, '!')
    ).toReversed()
    expect(() =>
      materializeDocument([record(DOCUMENT, 'DOCUMENT', undefined, ''), ...belowCycle])
    ).toThrow(TOO_DEEP)
    // Deep enough to exhaust the stack one call per level.
    expect(() => framesRead(nestedFrames(20_000))).toThrow(TOO_DEEP)
  })

  test('refuses components that place each other past the limit', () => {
    expect(() =>
      materializeDocument(componentChain(3), [], { onCyclicComponent: () => undefined })
    ).not.toThrow()
    expect(() =>
      materializeDocument(componentChain(2_000), [], { onCyclicComponent: () => undefined })
    ).toThrow(TOO_DEEP)
  })
})
