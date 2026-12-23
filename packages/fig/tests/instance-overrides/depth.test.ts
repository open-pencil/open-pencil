import { describe, expect, test } from 'bun:test'

import { DOCUMENT, PAGE, id, instance, record } from '#fig-tests/helpers/component-loops'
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

function read(changes: NodeChange[]) {
  const tooDeep: string[] = []
  const state = materializeDocument(changes, [], {
    onCyclicComponent: () => undefined,
    onTooDeepLayer: ({ layerId }) => tooDeep.push(layerId)
  })
  const frames = [...state.graph.nodes.values()].filter((node) => node.name.startsWith('FRAME '))
  return { frames: frames.length, tooDeep }
}

describe('layers nested past what the reader follows', () => {
  test('reads frames nested to the limit whole', () => {
    expect(read(nestedFrames(MAX_LAYER_DEPTH))).toEqual({ frames: MAX_LAYER_DEPTH, tooDeep: [] })
  })

  test('leaves out and reports the layer past the limit, with what it holds', () => {
    const past = id(FIRST + MAX_LAYER_DEPTH)
    expect(read(nestedFrames(MAX_LAYER_DEPTH + 1))).toEqual({
      frames: MAX_LAYER_DEPTH,
      tooDeep: [past]
    })
    // Deep enough to exhaust the stack one call per level.
    expect(read(nestedFrames(20_000))).toEqual({ frames: MAX_LAYER_DEPTH, tooDeep: [past] })
  })

  test('refuses components that place each other past the limit', () => {
    expect(read(componentChain(3)).tooDeep).toEqual([])
    expect(() => read(componentChain(MAX_LAYER_DEPTH + 44))).toThrow(
      `Components place each other more than ${MAX_LAYER_DEPTH} levels deep`
    )
  })
})
