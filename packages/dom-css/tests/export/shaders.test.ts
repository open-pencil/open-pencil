import { describe, expect, test } from 'bun:test'

import { serializeHTML } from '#dom-css/export/html'
import { sceneNodeToDesignDocument } from '#dom-css/export/projection'
import { sceneNodesToTailwindJSXWithLayers } from '#dom-css/export/tailwind-jsx'

import { SceneGraph, type Effect } from '@open-pencil/scene-graph'
import {
  createShaderEffect,
  createShaderPaint,
  withShaderPaints
} from '@open-pencil/scene-graph/shaders'

const PRESET = {
  components: [{ type: 'Aurora', props: { colorA: '#ff3300', speed: 2 } }, { type: 'FilmGrain' }]
}
const FRAME = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])
/** A JPEG's header through its frame, which declares a 37 × 21 image. */
const JPEG_FRAME = new Uint8Array([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00, 0xff, 0xc4, 0x00, 0x02, 0xff, 0xc0, 0x00, 0x11,
  0x08, 0x00, 0x15, 0x00, 0x25, 0x03
])

/** A layer with no children that fills with a shader, whose still frame is saved. */
function shaderLayer(frame = FRAME) {
  const graph = new SceneGraph()
  const { paint, shader } = createShaderPaint(PRESET)
  graph.images.set(shader.image, frame)
  const node = graph.createNode('RECTANGLE', graph.getPages()[0].id, {
    name: 'Glow',
    width: 200,
    height: 120,
    fills: [paint]
  })
  graph.updateNode(node.id, { pluginData: withShaderPaints(node, [paint], [shader]) })
  return { graph, id: node.id }
}

describe('shader fills in DOM exports', () => {
  test('Tailwind JSX plays the shader behind the layer instead of inlining its still frame', () => {
    const { graph, id } = shaderLayer()
    const { code, layerIds } = sceneNodesToTailwindJSXWithLayers(graph, [id])

    expect(code).not.toContain('data:image')
    expect(code).not.toContain('<img')
    expect(code).toContain('relative')
    expect(code).toContain('isolate')
    expect(code).toMatch(/<Shader className="[^"]*absolute[^"]*" disableTelemetry>/)
    expect(code).toContain('<Aurora colorA="#ff3300" speed={2} />')
    expect(code).toContain('<FilmGrain />')
    // The layer, then the shader and its two effects, which no layer produced.
    expect(layerIds).toEqual([id, null, null, null])
  })

  test('static HTML shows the still frame behind the layer', () => {
    const { graph, id } = shaderLayer()
    const html = serializeHTML(sceneNodeToDesignDocument(graph, id))

    expect(html).toMatch(
      /^<div[^>]*><img src="data:image\/png;base64,[^"]+" alt="" style="[^"]*z-index:-1/
    )
  })

  test('static HTML names an opaque still frame saved as JPEG as JPEG', () => {
    const { graph, id } = shaderLayer(JPEG_FRAME)
    const html = serializeHTML(sceneNodeToDesignDocument(graph, id))

    expect(html).toContain('<img src="data:image/jpeg;base64,')
  })
})

/** A card with a label, drawn through a Shader effect whose frame is saved. */
function shaderEffectCard(others: Effect[] = []) {
  const graph = new SceneGraph()
  const { effect, shader } = createShaderEffect({ components: [{ type: 'WaveDistortion' }] })
  graph.images.set(shader.image, FRAME)
  const card = graph.createNode('FRAME', graph.getPages()[0].id, {
    name: 'Card',
    width: 200,
    height: 120,
    opacity: 0.5,
    layoutMode: 'VERTICAL',
    paddingTop: 20,
    paddingRight: 20,
    paddingBottom: 20,
    paddingLeft: 20,
    fills: [{ type: 'SOLID', color: { r: 1, g: 0, b: 0, a: 1 }, opacity: 1, visible: true }],
    effects: [...others, effect]
  })
  graph.updateNode(card.id, { pluginData: withShaderPaints(card, [], [shader], card.effects) })
  graph.createNode('TEXT', card.id, { name: 'Label', text: 'Hello' })
  return { graph, id: card.id }
}

describe('Shader effects in DOM exports', () => {
  test('static HTML shows the frame the effect drew in place of the layer', () => {
    const { graph, id } = shaderEffectCard()
    const html = serializeHTML(sceneNodeToDesignDocument(graph, id))

    expect(html).toMatch(/^<img [^>]*src="data:image\/png;base64,[^"]+"/)
    expect(html).toContain('opacity: 0.5')
    expect(html).toContain('width: 200px')
    expect(html).not.toContain('Hello')
    expect(html).not.toContain('background')
    // The frame fills the whole box, not the content box an auto layout's padding leaves.
    expect(html).not.toContain('padding')
  })

  test('the frame keeps the drop shadow the canvas draws behind it, not the inner one it holds', () => {
    const shadow: Effect = {
      type: 'DROP_SHADOW',
      color: { r: 0, g: 0, b: 0, a: 1 },
      offset: { x: 0, y: 4 },
      radius: 0,
      spread: 0,
      visible: true
    }
    const { graph, id } = shaderEffectCard([shadow, { ...shadow, type: 'INNER_SHADOW' }])
    const html = serializeHTML(sceneNodeToDesignDocument(graph, id))

    expect(html).toMatch(/^<img [^>]*style="[^"]*box-shadow: 0px 4px 0px 0px/)
    expect(html).not.toContain('inset')
  })

  test("the frame keeps the layer's rounded corners, as Figma clips its own shader effects", () => {
    const { graph, id } = shaderEffectCard()
    graph.updateNode(id, { cornerRadius: 24 })
    const html = serializeHTML(sceneNodeToDesignDocument(graph, id))

    expect(html).toMatch(/^<img [^>]*style="[^"]*border-radius: 24px/)
  })

  test('Tailwind JSX shows the frame too, since the shaders library draws over no content', () => {
    const { graph, id } = shaderEffectCard()
    const { code, layerIds } = sceneNodesToTailwindJSXWithLayers(graph, [id])

    expect(code).toContain('<img')
    expect(code).toContain('data:image/png')
    expect(code).not.toContain('Hello')
    expect(layerIds).toEqual([id])
  })
})
