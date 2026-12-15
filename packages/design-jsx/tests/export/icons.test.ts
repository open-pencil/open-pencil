import { describe, expect, test } from 'bun:test'

import { sceneNodeToJSX } from '#design-jsx/export/index'

import { SceneGraph } from '@open-pencil/scene-graph'
import { iconGlyph, withIcon, withIconTint } from '@open-pencil/scene-graph/icons'
import type { Color } from '@open-pencil/scene-graph/primitives'

/** An icon frame as placing one leaves it: its name on the frame, its tinted path inside. */
function iconFrame(color: Color, name?: string, graph = new SceneGraph(), parentId?: string) {
  const frame = graph.createNode('FRAME', parentId ?? graph.getPages()[0].id, {
    name: name ?? 'home',
    width: 20,
    height: 20
  })
  graph.updateNode(frame.id, { pluginData: withIcon(frame, { name: 'lucide:home' }) })
  const path = graph.createNode('VECTOR', frame.id, {
    name: 'path',
    width: 20,
    height: 20,
    fills: [{ type: 'SOLID', color, opacity: 1, visible: true }]
  })
  graph.updateNode(path.id, { pluginData: withIconTint(path, ['fill']) })
  return { graph, frame }
}

const BLACK: Color = { r: 0, g: 0, b: 0, a: 1 }

/** A black icon at 12,8 in a card laid out as `layoutMode` says. */
function placedIcon(layoutMode: 'NONE' | 'HORIZONTAL') {
  const graph = new SceneGraph()
  const card = graph.createNode('FRAME', graph.getPages()[0].id, {
    name: 'Card',
    width: 100,
    height: 100,
    layoutMode
  })
  const { frame } = iconFrame(BLACK, undefined, graph, card.id)
  graph.updateNode(frame.id, { x: 12, y: 8 })
  return { graph, frame }
}

describe('icons in design JSX export', () => {
  test('write the icon by name, with its size and color, not its paths', () => {
    const { graph, frame } = iconFrame({ r: 79 / 255, g: 70 / 255, b: 229 / 255, a: 1 })
    expect(sceneNodeToJSX(frame.id, graph)).toBe(
      '<Icon name="lucide:home" size={20} color="#4F46E5" />'
    )
  })

  test('keep the alpha of a translucent color', () => {
    const { graph, frame } = iconFrame({ r: 79 / 255, g: 70 / 255, b: 229 / 255, a: 128 / 255 })
    expect(sceneNodeToJSX(frame.id, graph)).toBe(
      '<Icon name="lucide:home" size={20} color="#4F46E580" />'
    )
  })

  test('keep the alpha a translucent color tints its paths with in their opacity', () => {
    const { graph, frame } = iconFrame({ r: 79 / 255, g: 70 / 255, b: 229 / 255, a: 1 })
    const [path] = graph.getChildren(frame.id)
    graph.updateNode(path.id, {
      fills: path.fills.map((fill) => ({ ...fill, opacity: 128 / 255 })),
      pluginData: withIconTint(path, [{ paint: 'fill', opacities: [1] }])
    })
    expect(sceneNodeToJSX(frame.id, graph)).toBe(
      '<Icon name="lucide:home" size={20} color="#4F46E580" />'
    )
  })

  test('leave out black, the default color, and keep a layer name someone gave it', () => {
    const { graph, frame } = iconFrame({ r: 0, g: 0, b: 0, a: 1 }, 'Home')
    expect(sceneNodeToJSX(frame.id, graph)).toBe(
      '<Icon name="lucide:home" size={20} label="Home" />'
    )
  })

  test('write an icon whose paths were edited as the paths it draws', () => {
    const { graph, frame } = iconFrame({ r: 0, g: 0, b: 0, a: 1 })
    const node = graph.getNode(frame.id) ?? frame
    graph.updateNode(frame.id, {
      pluginData: withIcon(node, { name: 'lucide:home', glyph: iconGlyph(graph, node) })
    })
    graph.createNode('RECTANGLE', frame.id, { name: 'Badge', width: 4, height: 4 })
    const jsx = sceneNodeToJSX(frame.id, graph)
    expect(jsx).not.toContain('<Icon')
    // Both the icon's path and the added badge are written out.
    expect(jsx).toContain('name="path"')
    expect(jsx).toContain('name="Badge"')
  })

  test('leave out the name an icon was placed with, in the old style too', () => {
    const { graph, frame } = iconFrame({ r: 0, g: 0, b: 0, a: 1 }, 'Icon / lucide:home')
    expect(sceneNodeToJSX(frame.id, graph)).toBe('<Icon name="lucide:home" size={20} />')
  })

  test('keep where an icon sits in a parent without auto layout', () => {
    const { graph, frame } = placedIcon('NONE')
    expect(sceneNodeToJSX(frame.id, graph)).toBe(
      '<Icon name="lucide:home" x={12} y={8} size={20} />'
    )
  })

  test('leave the position of an icon in auto layout to the layout', () => {
    const { graph, frame } = placedIcon('HORIZONTAL')
    expect(sceneNodeToJSX(frame.id, graph)).toBe('<Icon name="lucide:home" size={20} />')
  })

  test('keep an absolute icon in auto layout where it sits', () => {
    const { graph, frame } = placedIcon('HORIZONTAL')
    graph.updateNode(frame.id, { layoutPositioning: 'ABSOLUTE' })
    expect(sceneNodeToJSX(frame.id, graph)).toBe(
      '<Icon name="lucide:home" position="absolute" x={12} y={8} size={20} />'
    )
  })
})
