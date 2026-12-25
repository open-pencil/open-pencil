import { describe, expect, test } from 'bun:test'

import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'
import { readListingPart, withListingPart } from '@open-pencil/scene-graph/behaviours'
import {
  colorToFill,
  getNodeOkHCLPayloads,
  rememberPaintOkHCL
} from '@open-pencil/scene-graph/color'
import { readIcon, readIconTint, withIcon, withIconTint } from '@open-pencil/scene-graph/icons'
import { parseInstanceLayerId } from '@open-pencil/scene-graph/instances'
import { setInstanceOverride } from '@open-pencil/scene-graph/instances/overrides'
import {
  createShaderPaint,
  readShaderPaints,
  withShaderPaints,
  type ShaderPreset
} from '@open-pencil/scene-graph/shaders'
import { expectDefined } from '@open-pencil/test-support/assert'

const RED = { r: 1, g: 0, b: 0, a: 1 }
const BLUE = { r: 0, g: 0, b: 1, a: 1 }
const AURORA: ShaderPreset = { components: [{ type: 'Aurora' }] }
const SWIRL: ShaderPreset = { components: [{ type: 'Swirl' }] }

function mark(
  graph: SceneGraph,
  node: SceneNode,
  changes: (node: SceneNode) => Partial<SceneNode>
) {
  graph.updateNode(node.id, changes(expectDefined(graph.getNode(node.id), node.name)))
}

/** A Button whose Icon frame draws `lucide:home` with one tinted path, and a Swatch shader. */
function button() {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const component = graph.createNode('COMPONENT', page, { name: 'Button' })
  const icon = graph.createNode('FRAME', component.id, { name: 'Icon' })
  mark(graph, icon, (node) => ({ pluginData: withIcon(node, { name: 'lucide:home' }) }))
  const path = graph.createNode('VECTOR', icon.id, {
    name: 'path',
    fills: [colorToFill(RED)],
    strokes: [{ ...colorToFill(RED), weight: 1, align: 'CENTER' }]
  })
  mark(graph, path, (node) => ({ pluginData: withIconTint(node, ['fill']) }))
  mark(graph, path, (node) => rememberPaintOkHCL(node, 'fill', 0, { h: 30, c: 0.2, l: 0.6 }))
  const { paint, shader } = createShaderPaint(AURORA)
  const swatch = graph.createNode('RECTANGLE', component.id, { name: 'Swatch', fills: [paint] })
  mark(graph, swatch, (node) => ({ pluginData: withShaderPaints(node, [paint], [shader]) }))
  const instance = expectDefined(graph.createInstance(component.id, page), 'instance')
  const copyOf = (name: string, of: SceneNode = instance) =>
    expectDefined(
      [...graph.getAllNodes()].find(
        (node) => node.name === name && graph.isDescendant(node.id, of.id)
      ),
      `copy of ${name}`
    )
  /** The copy overrides `fields`, as an edit inside the instance records it. */
  const override = (copy: SceneNode, changes: Partial<SceneNode>) => {
    const path = expectDefined(parseInstanceLayerId(copy.id), `path of ${copy.name}`).path
    for (const [field, value] of Object.entries(changes))
      setInstanceOverride(instance.instanceOverrides, path, field, value)
    graph.updateNode(copy.id, changes)
  }
  return { graph, component, icon, path, swatch, shader, instance, copyOf, override }
}

describe('content marks in instance sync', () => {
  test('an icon swapped on the component reaches its instances', () => {
    const { graph, component, icon, copyOf } = button()
    mark(graph, icon, (node) => ({ pluginData: withIcon(node, { name: 'lucide:star' }) }))
    graph.syncInstances(component.id)
    expect(readIcon(copyOf('Icon'))?.name).toBe('lucide:star')
  })

  test('paint marks follow their paints, and a copy that overrides one list keeps its own', () => {
    const { graph, component, path, instance, copyOf, override } = button()
    const other = expectDefined(
      graph.createInstance(component.id, graph.getPages()[0].id),
      'instance'
    )
    const copy = copyOf('path')
    override(copy, {
      fills: [colorToFill(BLUE)],
      ...rememberPaintOkHCL(copy, 'fill', 0, { h: 260, c: 0.2, l: 0.5 })
    })

    mark(graph, path, (node) => rememberPaintOkHCL(node, 'fill', 0, { h: 120, c: 0.1, l: 0.7 }))
    mark(graph, path, (node) => rememberPaintOkHCL(node, 'stroke', 0, { h: 90, c: 0.1, l: 0.8 }))
    mark(graph, path, (node) => ({ pluginData: withIconTint(node, ['stroke']) }))
    graph.syncInstances(component.id)

    const hues = (node: SceneNode) =>
      getNodeOkHCLPayloads(node).map(({ kind, color }) => [kind, color.h])
    expect(hues(copyOf('path', other))).toEqual([
      ['fill', 120],
      ['stroke', 90]
    ])
    expect(readIconTint(copyOf('path', other))).toEqual(['stroke'])
    // Its fills are its own, so are the fill's OkHCL color and whether the icon's color sets them.
    expect(hues(copyOf('path', instance))).toEqual([
      ['fill', 260],
      ['stroke', 90]
    ])
    expect(readIconTint(copyOf('path', instance))).toEqual(['fill', 'stroke'])
  })

  test('a shader follows the component unless the copy has fills of its own', () => {
    const { graph, component, swatch, shader, instance, copyOf, override } = button()
    const other = expectDefined(
      graph.createInstance(component.id, graph.getPages()[0].id),
      'instance'
    )
    const own = createShaderPaint(SWIRL)
    const copy = copyOf('Swatch')
    override(copy, {
      fills: [own.paint],
      pluginData: withShaderPaints(copy, [own.paint], [own.shader])
    })

    const changed = { ...shader, preset: { components: [{ type: 'Waves' }] } }
    mark(graph, swatch, (node) => ({ pluginData: withShaderPaints(node, node.fills, [changed]) }))
    graph.syncInstances(component.id)

    expect(readShaderPaints(copyOf('Swatch', other))).toEqual([changed])
    expect(readShaderPaints(copyOf('Swatch', instance))).toEqual([own.shader])
  })

  test('content an instance put in its own slot keeps its marks', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0].id
    const component = graph.createNode('COMPONENT', page, {
      name: 'Card',
      componentPropertyDefinitions: [
        { id: 'card:body', name: 'Body', type: 'SLOT', defaultValue: '' }
      ]
    })
    const slot = graph.createNode('FRAME', component.id, {
      name: 'Body',
      componentPropertyReferences: [{ propertyId: 'card:body', field: 'SLOT_CONTENT' }]
    })
    const icon = graph.createNode('FRAME', slot.id, { name: 'Icon' })
    mark(graph, icon, (node) => ({ pluginData: withIcon(node, { name: 'lucide:home' }) }))
    const owned = expectDefined(graph.createInstance(component.id, page), 'instance')
    graph.updateNode(owned.id, { componentPropertyAssignments: { 'card:body': '' } })
    const plain = expectDefined(graph.createInstance(component.id, page), 'instance')

    mark(graph, icon, (node) => ({ pluginData: withIcon(node, { name: 'lucide:star' }) }))
    graph.syncInstances(component.id)

    const iconIn = (instance: SceneNode) =>
      readIcon(expectDefined(graph.getChildren(graph.getChildren(instance.id)[0].id)[0], 'icon'))
        ?.name
    expect(iconIn(owned)).toBe('lucide:home')
    expect(iconIn(plain)).toBe('lucide:star')
  })

  test('a nested instance swapped to another component keeps its marks but its listing role', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0].id
    const star = graph.createNode('COMPONENT', page, { name: 'Star' })
    const heart = graph.createNode('COMPONENT', page, { name: 'Heart' })
    const menu = graph.createNode('COMPONENT', page, { name: 'Menu' })
    const entry = expectDefined(graph.createInstance(star.id, menu.id), 'entry')
    mark(graph, entry, (node) => ({ pluginData: withIcon(node, { name: 'lucide:star' }) }))
    const instance = expectDefined(graph.createInstance(menu.id, page), 'instance')
    const copy = expectDefined(graph.getChildren(instance.id)[0], 'copy')
    graph.swapInstanceComponent(copy.id, heart.id)
    mark(graph, copy, (node) => ({ pluginData: withIcon(node, { name: 'lucide:heart' }) }))

    mark(graph, entry, (node) => ({ pluginData: withIcon(node, { name: 'lucide:sun' }) }))
    mark(graph, entry, (node) => ({ pluginData: withListingPart(node, 'label') }))
    graph.syncInstances(menu.id)

    const swapped = expectDefined(graph.getNode(copy.id), 'swapped copy')
    expect(swapped.componentId).toBe(heart.id)
    expect(readIcon(swapped)?.name).toBe('lucide:heart')
    expect(readListingPart(swapped)).toBe('label')
  })
})
