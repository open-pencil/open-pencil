import * as v from 'valibot'

import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import type { Vector } from '@open-pencil/scene-graph/primitives'
import {
  shaderOfEffect,
  shaderOfPaint,
  type ShaderComponent,
  type ShaderPaint
} from '@open-pencil/scene-graph/shaders'

import type { ShaderEdit } from '#core/editor/types'
import {
  createSceneGeometry,
  type RotationPreview,
  type ViewportTransform
} from '#core/geometry/index'
import {
  loadedShaderCatalog,
  type ShaderBinding,
  type ShaderDefinition,
  type ShaderPropControl
} from '#core/shaders/index'

/** Shader handles are drawn as gradient handles are: dots 8 px across. */
export const SHADER_HANDLE = {
  dotRadius: 4,
  /** How far past a dot's edge a press still takes it. */
  hitSlop: 3,
  /** How far beyond a shape's edge its turning handle sits, in screen pixels. */
  rotationReach: 20
} as const

/**
 * A handle on the canvas for a prop of the shader component being edited: a point the prop places,
 * a point an item of a list prop places, coloured as the item is, the edge of a shape's box, or the
 * direction it is turned to.
 */
export type ShaderHandle =
  | { kind: 'point'; prop: string; item?: number; color?: string; local: Vector }
  | {
      kind: 'size'
      axis: 'width' | 'height'
      binding: ShaderBinding
      center: Vector
      local: Vector
    }
  | { kind: 'rotation'; binding: ShaderBinding; center: Vector; local: Vector }

/** A handle with where it sits on screen. */
export type PlacedShaderHandle = ShaderHandle & { screen: Vector; centerScreen?: Vector }

const pointSchema = v.object({ x: v.number(), y: v.number() })

/** The entry of the paint's or effect's shader the edit names, null when it draws none. */
function editedShaderEntry(node: SceneNode, edit: ShaderEdit): ShaderPaint | null {
  if (edit.list === 'effects') {
    const effect = node.effects.at(edit.index)
    return effect ? shaderOfEffect(node, effect) : null
  }
  const paint = node[edit.list].at(edit.index)
  return paint ? shaderOfPaint(node, paint) : null
}

/** The shader the edit names, its layer, and the component of its preset being edited. */
export function editedShader(
  graph: SceneGraph,
  edit: ShaderEdit | null | undefined
): { node: SceneNode; shader: ShaderPaint; component: ShaderComponent } | null {
  if (!edit) return null
  const node = graph.getNode(edit.nodeId)
  if (!node) return null
  const shader = editedShaderEntry(node, edit)
  const component = shader?.preset.components.at(edit.component)
  return shader && component ? { node, shader, component } : null
}

function propValue(component: ShaderComponent, prop: ShaderPropControl | undefined, key: string) {
  return component.props?.[key] ?? prop?.default
}

/** A box binding's size in the layer's pixels from its prop, as the library's editor reads it. */
export function boundSize(binding: ShaderBinding, value: number, height: number): number {
  if (binding.as === 'canvas-height') return value * height
  if (binding.as === 'half-canvas-height') return value * 2 * height
  return value
}

/** The prop a box binding sets for a size in the layer's pixels. */
export function sizeValue(binding: ShaderBinding, size: number, height: number): number {
  if (height === 0) return 0
  if (binding.as === 'canvas-height') return size / height
  if (binding.as === 'half-canvas-height') return size / (2 * height)
  return size
}

function positionHandles(
  definition: ShaderDefinition,
  component: ShaderComponent,
  size: { width: number; height: number }
): ShaderHandle[] {
  const toLocal = ({ x, y }: Vector): Vector => ({ x: x * size.width, y: y * size.height })
  return definition.props.flatMap((prop): ShaderHandle[] => {
    const value = propValue(component, prop, prop.key)
    if (prop.kind === 'position') {
      const point = v.safeParse(pointSchema, value)
      return point.success ? [{ kind: 'point', prop: prop.key, local: toLocal(point.output) }] : []
    }
    if (prop.kind !== 'list' || !Array.isArray(value)) return []
    const placeField = Object.entries(prop.item).find(([, kind]) => kind === 'position')?.[0]
    const colorField = Object.entries(prop.item).find(([, kind]) => kind === 'color')?.[0]
    if (!placeField) return []
    return value.flatMap((item: unknown, index): ShaderHandle[] => {
      if (!item || typeof item !== 'object') return []
      const point = v.safeParse(pointSchema, Reflect.get(item, placeField))
      const color = colorField ? Reflect.get(item, colorField) : undefined
      if (!point.success) return []
      return [
        {
          kind: 'point',
          prop: prop.key,
          item: index,
          ...(typeof color === 'string' && { color }),
          local: toLocal(point.output)
        }
      ]
    })
  })
}

function boxHandles(
  definition: ShaderDefinition,
  component: ShaderComponent,
  size: { width: number; height: number }
): ShaderHandle[] {
  const { bindings } = definition
  const prop = (key: string) => definition.props.find((item) => item.key === key)
  const centerValue = bindings.x
    ? propValue(component, prop(bindings.x.prop), bindings.x.prop)
    : null
  const center = v.safeParse(pointSchema, centerValue)
  if (!center.success) return []
  const local = { x: center.output.x * size.width, y: center.output.y * size.height }
  const turn = bindings.rotation
    ? Number(propValue(component, prop(bindings.rotation.prop), bindings.rotation.prop) ?? 0)
    : 0
  const angle = (turn * Math.PI) / 180
  const along = (distance: number, offset = 0): Vector => ({
    x: local.x + Math.cos(angle + offset) * distance,
    y: local.y + Math.sin(angle + offset) * distance
  })
  const half = (binding: ShaderBinding | undefined) => {
    const value = binding
      ? Number(propValue(component, prop(binding.prop), binding.prop))
      : Number.NaN
    return Number.isFinite(value) && binding ? boundSize(binding, value, size.height) / 2 : null
  }
  const handles: ShaderHandle[] = []
  const width = half(bindings.width)
  const height = half(bindings.height)
  if (bindings.width && width !== null)
    handles.push({
      kind: 'size',
      axis: 'width',
      binding: bindings.width,
      center: local,
      local: along(width)
    })
  // A circle sizes both sides by one prop, so one handle sets it.
  if (bindings.height && height !== null && bindings.height.prop !== bindings.width?.prop)
    handles.push({
      kind: 'size',
      axis: 'height',
      binding: bindings.height,
      center: local,
      local: along(height, Math.PI / 2)
    })
  if (bindings.rotation)
    handles.push({
      kind: 'rotation',
      binding: bindings.rotation,
      center: local,
      local: along(Math.max(width ?? 0, height ?? 0))
    })
  return handles
}

/** The handles of the edited shader component's props, in the layer's own pixels. */
export function shaderHandles(
  graph: SceneGraph,
  edit: ShaderEdit | null | undefined
): ShaderHandle[] {
  const edited = editedShader(graph, edit)
  const definition = loadedShaderCatalog()?.find((item) => item.name === edited?.component.type)
  if (!edited || !definition) return []
  const { node, component } = edited
  return [
    ...boxHandles(definition, component, node),
    ...positionHandles(definition, component, node)
  ]
}

/** Whether the edited shader component has handles, which then replace the selection's. */
export function hasShaderHandles(graph: SceneGraph, edit: ShaderEdit | null | undefined): boolean {
  return shaderHandles(graph, edit).length > 0
}

/** The edited shader's handles where they sit on screen; a turning handle sits past the shape. */
export function shaderHandleLayout(
  graph: SceneGraph,
  edit: ShaderEdit | null | undefined,
  viewport: ViewportTransform,
  preview?: RotationPreview | null
): PlacedShaderHandle[] {
  const edited = editedShader(graph, edit)
  if (!edited) return []
  const geometry = createSceneGeometry(graph, preview)
  const screen = (point: Vector) => geometry.toScreen(edited.node, point, viewport)
  return shaderHandles(graph, edit).map((handle) => {
    if (handle.kind === 'point') return { ...handle, screen: screen(handle.local) }
    const centerScreen = screen(handle.center)
    const at = screen(handle.local)
    if (handle.kind === 'size') return { ...handle, screen: at, centerScreen }
    const dx = at.x - centerScreen.x
    const dy = at.y - centerScreen.y
    const length = Math.hypot(dx, dy)
    const reach = length + SHADER_HANDLE.rotationReach
    const unit = length > 0 ? { x: dx / length, y: dy / length } : { x: 1, y: 0 }
    return {
      ...handle,
      centerScreen,
      screen: { x: centerScreen.x + unit.x * reach, y: centerScreen.y + unit.y * reach }
    }
  })
}

/** The prop of the edited component that dragging `handle` writes. */
export function shaderHandleProp(handle: ShaderHandle): string {
  return handle.kind === 'point' ? handle.prop : handle.binding.prop
}

/** What tells `handle` from the component's other handles: its kind, prop, item, and axis. */
function handleIdentity(handle: ShaderHandle): string {
  return JSON.stringify([
    handle.kind,
    shaderHandleProp(handle),
    handle.kind === 'point' ? handle.item : undefined,
    handle.kind === 'size' ? handle.axis : undefined
  ])
}

/** How many items of `prop`'s list `handles` place. */
function listItems(handles: readonly ShaderHandle[], prop: string): number {
  return handles.filter(
    (item) => item.kind === 'point' && item.prop === prop && item.item !== undefined
  ).length
}

/**
 * `handle`, pressed while the component had `pressed`, among `handles` read from it again, with
 * the centre it turns or sizes around now: null once it is gone, or once its list holds a different
 * number of items, when the index it was pressed at may name another item.
 */
export function shaderHandleAgain(
  pressed: readonly ShaderHandle[],
  handle: ShaderHandle,
  handles: readonly ShaderHandle[]
): ShaderHandle | null {
  if (handle.kind === 'point' && handle.item !== undefined) {
    if (listItems(pressed, handle.prop) !== listItems(handles, handle.prop)) return null
  }
  const identity = handleIdentity(handle)
  return handles.find((item) => handleIdentity(item) === identity) ?? null
}

/** The handle under a screen point, the last drawn first where they overlap. */
export function shaderHandleAt(
  layout: readonly PlacedShaderHandle[],
  screen: Vector
): PlacedShaderHandle | null {
  const reach = SHADER_HANDLE.dotRadius + SHADER_HANDLE.hitSlop
  for (let index = layout.length - 1; index >= 0; index--) {
    const handle = layout[index]
    if (Math.hypot(screen.x - handle.screen.x, screen.y - handle.screen.y) <= reach) return handle
  }
  return null
}

/**
 * `component` with `handle` dragged to `local`, a point in the layer's pixels: a point takes it
 * across and down from 0 to 1, a side its distance from the shape's centre, and a turn its
 * direction from the centre in degrees.
 */
export function withShaderHandleAt(
  component: ShaderComponent,
  handle: ShaderHandle,
  local: Vector,
  size: { width: number; height: number }
): ShaderComponent {
  const props = { ...component.props }
  if (handle.kind === 'point') {
    const point = {
      x: size.width === 0 ? 0 : local.x / size.width,
      y: size.height === 0 ? 0 : local.y / size.height
    }
    if (handle.item === undefined) {
      const current = props[handle.prop]
      props[handle.prop] = { ...(current && typeof current === 'object' ? current : {}), ...point }
    } else {
      const definition = loadedShaderCatalog()
        ?.find((item) => item.name === component.type)
        ?.props.find((prop) => prop.key === handle.prop)
      // A list the component leaves out draws its default, whose items the handles show.
      const current: unknown = propValue(component, definition, handle.prop)
      const list: unknown[] = Array.isArray(current) ? [...current] : []
      const field =
        definition?.kind === 'list'
          ? Object.entries(definition.item).find(([, kind]) => kind === 'position')?.[0]
          : undefined
      const item: unknown = list[handle.item]
      if (field && item && typeof item === 'object') list[handle.item] = { ...item, [field]: point }
      props[handle.prop] = list
    }
  } else {
    const dx = local.x - handle.center.x
    const dy = local.y - handle.center.y
    if (handle.kind === 'size') {
      props[handle.binding.prop] = sizeValue(handle.binding, Math.hypot(dx, dy) * 2, size.height)
    } else {
      const degrees = (Math.atan2(dy, dx) * 180) / Math.PI
      props[handle.binding.prop] = Math.round(((degrees % 360) + 360) % 360)
    }
  }
  return { ...component, props }
}
