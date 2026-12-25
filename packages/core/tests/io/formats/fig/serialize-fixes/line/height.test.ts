import { describe, expect, test } from 'bun:test'

import { toKiwi } from '#core-tests/io/formats/fig/serialize-fixes/helpers'

import { SceneGraph } from '@open-pencil/scene-graph'
import { lineHeightPixels, pixelLength } from '@open-pencil/scene-graph/text'
import { expectDefined } from '@open-pencil/test-support/assert'
import { reopenFig } from '@open-pencil/test-support/fig/fixtures'
import { firstPageId } from '@open-pencil/test-support/scene'

describe('Fix 4: text lineHeight serialization', () => {
  test('text node with explicit lineHeight uses that value', () => {
    const graph = new SceneGraph()
    const node = graph.createNode('TEXT', firstPageId(graph), {
      name: 'ExplicitLH',
      x: 0,
      y: 0,
      width: 100,
      height: 20,
      text: 'Hello',
      fontFamily: 'Inter',
      fontWeight: 400,
      fontSize: 16,
      lineHeight: pixelLength(24)
    })

    const changes = toKiwi(node, graph)
    expect(changes[0].lineHeight).toEqual({ value: 24, units: 'PIXELS' })
  })

  test('text node in auto line height writes it as Figma does', () => {
    const graph = new SceneGraph()
    const node = graph.createNode('TEXT', firstPageId(graph), {
      name: 'DefaultLH',
      x: 0,
      y: 0,
      width: 100,
      height: 20,
      text: 'Hello',
      fontFamily: 'Inter',
      fontWeight: 400,
      fontSize: 16
    })

    const changes = toKiwi(node, graph)
    expect(changes[0].lineHeight).toEqual({ value: 100, units: 'PERCENT' })
  })

  test('lineHeight survives roundtrip through export/parse', async () => {
    const graph = new SceneGraph()
    graph.createNode('TEXT', firstPageId(graph), {
      name: 'Roundtrip',
      x: 0,
      y: 0,
      width: 100,
      height: 20,
      text: 'Hello',
      fontFamily: 'Inter',
      fontWeight: 400,
      fontSize: 16,
      lineHeight: pixelLength(28)
    })

    const reimported = await reopenFig(graph)

    const textNode = expectDefined(
      [...reimported.nodes.values()].find((n) => n.type === 'TEXT'),
      'text node'
    )
    expect(lineHeightPixels(textNode.lineHeight, textNode.fontSize)).toBe(28)
  })
})

// ---------------------------------------------------------------------------
// Fix 5 — Font family normalization in derivedTextData
// ---------------------------------------------------------------------------
