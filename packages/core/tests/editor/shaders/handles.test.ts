import { beforeAll, describe, expect, test } from 'bun:test'

import { SceneGraph } from '@open-pencil/scene-graph'
import {
  createShaderEffect,
  createShaderPaint,
  withShaderPaints,
  type ShaderComponent
} from '@open-pencil/scene-graph/shaders'
import { expectDefined } from '@open-pencil/test-support/assert'

import { shaderHandles, withShaderHandleAt, type ShaderHandle } from '#core/editor/handles/shader'
import type { ShaderEdit } from '#core/editor/types'
import { loadShaderCatalog } from '#core/shaders'

beforeAll(async () => {
  await loadShaderCatalog()
})

const SIZE = { width: 200, height: 100 }

/** A 200 × 100 layer filled with `component`, and the edit naming it. */
function filled(component: ShaderComponent) {
  const graph = new SceneGraph()
  const { paint, shader } = createShaderPaint({ components: [component] })
  const node = graph.createNode('RECTANGLE', graph.getPages()[0].id, { ...SIZE, fills: [paint] })
  graph.updateNode(node.id, { pluginData: withShaderPaints(node, [paint], [shader]) })
  const edit: ShaderEdit = { nodeId: node.id, list: 'fills', index: 0, component: 0 }
  return { graph, edit }
}

const handle = (handles: ShaderHandle[], kind: ShaderHandle['kind'], prop?: string) =>
  expectDefined(
    handles.find(
      (item) =>
        item.kind === kind &&
        (prop === undefined || (item.kind === 'point' ? item.prop : item.binding.prop) === prop)
    ),
    `${kind} handle`
  )

describe('shader handles', () => {
  test('a position prop is a point across and down the layer', () => {
    const { graph, edit } = filled({ type: 'Aurora', props: { center: { x: 0.25, y: 0.5 } } })
    expect(handle(shaderHandles(graph, edit), 'point', 'center').local).toEqual({ x: 50, y: 50 })
  })

  test('an unset position prop sits at its default', () => {
    const { graph, edit } = filled({ type: 'Aurora' })
    expect(handle(shaderHandles(graph, edit), 'point', 'center').local).toEqual({ x: 100, y: 0 })
  })

  test('each light of a list is a point in its own colour', () => {
    const lights = [
      { position: { x: 0.1, y: 0.2 }, color: '#ff0000', intensity: 1 },
      { position: { x: 0.9, y: 0.8 }, color: '#00ff00', intensity: 1 }
    ]
    const { graph, edit } = filled({ type: 'Irradiance', props: { lights } })
    const points = shaderHandles(graph, edit).filter(
      (item) => item.kind === 'point' && item.prop === 'lights'
    )
    expect(points).toEqual([
      { kind: 'point', prop: 'lights', item: 0, color: '#ff0000', local: { x: 20, y: 20 } },
      { kind: 'point', prop: 'lights', item: 1, color: '#00ff00', local: { x: 180, y: 80 } }
    ])
  })

  test('a circle has one handle on its edge, its radius in the layer’s height', () => {
    const { graph, edit } = filled({
      type: 'Circle',
      props: { center: { x: 0.5, y: 0.5 }, radius: 0.4 }
    })
    const handles = shaderHandles(graph, edit)
    expect(handles.filter((item) => item.kind === 'size')).toHaveLength(1)
    // Circle sizes its box as the full layer height times its radius.
    expect(handle(handles, 'size', 'radius').local).toEqual({ x: 120, y: 50 })
  })

  test('dragging a handle sets the prop it stands for', () => {
    const { graph, edit } = filled({
      type: 'Star',
      props: { center: { x: 0.5, y: 0.5 }, radius: 0.25, rotation: 0 }
    })
    const handles = shaderHandles(graph, edit)
    const component: ShaderComponent = {
      type: 'Star',
      props: { center: { x: 0.5, y: 0.5 }, radius: 0.25, rotation: 0 }
    }
    expect(
      withShaderHandleAt(component, handle(handles, 'point', 'center'), { x: 50, y: 25 }, SIZE)
        .props?.center
    ).toEqual({
      x: 0.25,
      y: 0.25
    })
    const size = handle(handles, 'size', 'radius')
    expect(size.kind === 'size' && size.binding.as).toBe('half-canvas-height')
    // A half-height radius of 0.25 reaches 25 px from the centre; dragged out to 50 px it is 0.5.
    expect(size.local).toEqual({ x: 125, y: 50 })
    expect(withShaderHandleAt(component, size, { x: 150, y: 50 }, SIZE).props?.radius).toBe(0.5)
    const turn = handle(handles, 'rotation', 'rotation')
    expect(withShaderHandleAt(component, turn, { x: 100, y: 100 }, SIZE).props?.rotation).toBe(90)
  })

  test('a list item’s point moves alone, its colour kept', () => {
    const lights = [
      { position: { x: 0.1, y: 0.2 }, color: '#ff0000', intensity: 1 },
      { position: { x: 0.9, y: 0.8 }, color: '#00ff00', intensity: 1 }
    ]
    const component: ShaderComponent = { type: 'Irradiance', props: { lights } }
    const { graph, edit } = filled(component)
    const second = expectDefined(
      shaderHandles(graph, edit).find((item) => item.kind === 'point' && item.item === 1)
    )
    expect(withShaderHandleAt(component, second, { x: 100, y: 50 }, SIZE).props?.lights).toEqual([
      lights[0],
      { ...lights[1], position: { x: 0.5, y: 0.5 } }
    ])
  })

  test('dragging a light of a list left at its default keeps the default’s other lights', () => {
    const component: ShaderComponent = { type: 'Irradiance' }
    const { graph, edit } = filled(component)
    const points = shaderHandles(graph, edit).filter(
      (item) => item.kind === 'point' && item.prop === 'lights'
    )
    expect(points.length).toBeGreaterThan(1)
    const lights = withShaderHandleAt(component, points[0], { x: 100, y: 50 }, SIZE).props?.lights
    expect(Array.isArray(lights) ? lights.length : 0).toBe(points.length)
    expect(Array.isArray(lights) ? lights[0] : null).toMatchObject({ position: { x: 0.5, y: 0.5 } })
  })

  test('a Shader effect’s component has handles as a paint’s does', () => {
    const graph = new SceneGraph()
    const { effect, shader } = createShaderEffect({
      components: [{ type: 'Bulge', props: { center: { x: 0.5, y: 0.5 } } }]
    })
    const node = graph.createNode('RECTANGLE', graph.getPages()[0].id, {
      ...SIZE,
      effects: [effect]
    })
    graph.updateNode(node.id, { pluginData: withShaderPaints(node, [], [shader], [effect]) })
    const edit: ShaderEdit = { nodeId: node.id, list: 'effects', index: 0, component: 0 }
    expect(handle(shaderHandles(graph, edit), 'point', 'center').local).toEqual({ x: 100, y: 50 })
  })
})
