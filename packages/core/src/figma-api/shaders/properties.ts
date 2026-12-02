import * as v from 'valibot'

import { effectiveFigmaRawNodeFields } from '@open-pencil/fig'
import { variableAlias } from '@open-pencil/fig/node-change'
import { guidToString, stringToGuid } from '@open-pencil/kiwi/fig/guid'
import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { BLACK } from '@open-pencil/scene-graph/constants'
import type { Color } from '@open-pencil/scene-graph/primitives'

import { parseFigmaAt } from '#core/figma-api/validation'

/** The type of a shader's property, as the plugin API names it. */
export type FigmaShaderPropertyType =
  | 'BOOLEAN'
  | 'TEXT'
  | 'NUMBER'
  | 'IMAGE'
  | 'INSTANCE_SWAP'
  | 'SLOT'
  | 'COLOR'
  | 'POINT'
  | 'LINE'
  | 'CIRCLE'
  | 'CIRCLE_POINT'
  | 'COLOR_POINT'
  | 'GRADIENT'

export interface FigmaShaderPropertyDefinition {
  readonly name: string
  readonly type: FigmaShaderPropertyType
  readonly defaultValue?: unknown
  readonly description?: string
}

const unitSchema = v.pipe(v.number(), v.minValue(0), v.maxValue(1))
const rgbSchema = v.strictObject({
  r: unitSchema,
  g: unitSchema,
  b: unitSchema,
  a: v.optional(unitSchema)
})
const aliasSchema = v.strictObject({ type: v.literal('VARIABLE_ALIAS'), id: v.string() })
const colorOrAliasSchema = v.union([rgbSchema, aliasSchema])
const point = { x: v.number(), y: v.number() }

/**
 * Every value the plugin API takes for a Figma shader's property, in the order Figma tries them,
 * so a value none matches is refused with each shape's problem as Figma lists them.
 */
const shaderPropertyValueSchema = v.union([
  v.boolean(),
  v.string(),
  v.number(),
  rgbSchema,
  v.strictObject(point),
  v.strictObject({ ...point, x2: v.number(), y2: v.number() }),
  v.strictObject({ ...point, radius: v.number() }),
  v.strictObject({ ...point, radius: v.number(), angle: v.number() }),
  v.strictObject({ ...point, color: colorOrAliasSchema }),
  v.strictObject({
    stops: v.array(v.strictObject({ position: v.number(), color: colorOrAliasSchema }))
  }),
  aliasSchema
])

type Value = v.InferOutput<typeof shaderPropertyValueSchema>

/**
 * `value` set on a shader's property, checked against every shape a property can take, or Figma's
 * refusal of it from `method` for `property`, worded from `at`, where it sits in what was set.
 */
export function parseShaderPropertyValue(
  value: unknown,
  method: string,
  property: string,
  at: readonly (string | number)[]
): Value {
  return parseFigmaAt(shaderPropertyValueSchema, value, method, property, at)
}
type Alias = v.InferOutput<typeof aliasSchema>

/** A script's shader `properties`, keyed by property id; none when it leaves them out. */
export function scriptShaderProperties(properties: unknown): Record<string, unknown> {
  return v.parse(v.record(v.string(), v.unknown()), properties ?? {})
}

/** Figma's error for a shader id that names no shader `method` can apply. */
export function invalidShaderId(method: string, id: string): Error {
  return new Error(
    `in ${method}: Invalid shader id "${id}". Expected an id from figma.listAvailableShaders().`
  )
}

const vectorSchema = v.object({ x: v.number(), y: v.number() })
const colorSchema = v.object({
  r: v.number(),
  g: v.number(),
  b: v.number(),
  a: v.optional(v.number())
})
const guidSchema = v.object({ sessionID: v.number(), localID: v.number() })
const variableDataSchema = v.object({
  value: v.optional(v.record(v.string(), v.unknown())),
  dataType: v.optional(v.string())
})

/**
 * How one type of property reads from and writes to `.fig`: the field of a variable value that
 * holds it, the data type written beside it, the value Figma writes as an assignment's placeholder,
 * and Figma's words for the value it expects.
 */
interface PropertyKind {
  type: FigmaShaderPropertyType
  dataType: string
  field: string
  placeholder: Record<string, unknown>
  expects: string
  /** The plugin API's value from the variable value's field, or undefined for one it cannot read. */
  read(stored: unknown): Value | undefined
  /** The variable value's field from a value of this kind, or null for a value of another kind. */
  write(value: Value): unknown
}

function readColor(stored: unknown): Color | undefined {
  const color = v.safeParse(colorSchema, stored)
  return color.success ? { ...color.output, a: color.output.a ?? 1 } : undefined
}

function writeColor(value: unknown): Color | null {
  const color = v.safeParse(rgbSchema, value)
  return color.success ? { ...color.output, a: color.output.a ?? 1 } : null
}

const object = (value: Value): Record<string, unknown> | null =>
  typeof value === 'object' && !('type' in value) ? value : null

const finite = (record: Record<string, unknown> | null, ...keys: string[]) =>
  record !== null && keys.every((key) => typeof record[key] === 'number')

/** A colour as a variable value, as a colour point and a gradient stop hold theirs. */
function colorData(color: Color) {
  return { value: { colorValue: color }, dataType: 'COLOR', resolvedDataType: 'COLOR' }
}

const KINDS: Partial<Record<string, PropertyKind>> = {
  NUMBER: {
    type: 'NUMBER',
    dataType: 'FLOAT',
    field: 'floatValue',
    placeholder: { floatValue: 0 },
    expects: 'a number',
    read: (stored) => (typeof stored === 'number' ? stored : undefined),
    write: (value) => (typeof value === 'number' ? value : null)
  },
  BOOL: {
    type: 'BOOLEAN',
    dataType: 'BOOLEAN',
    field: 'boolValue',
    placeholder: { boolValue: false },
    expects: 'a boolean',
    read: (stored) => (typeof stored === 'boolean' ? stored : undefined),
    write: (value) => (typeof value === 'boolean' ? value : null)
  },
  TEXT: {
    type: 'TEXT',
    dataType: 'STRING',
    field: 'textValue',
    placeholder: {},
    expects: 'a string',
    read: (stored) => (typeof stored === 'string' ? stored : undefined),
    write: (value) => (typeof value === 'string' ? value : null)
  },
  COLOR: {
    type: 'COLOR',
    dataType: 'COLOR',
    field: 'colorValue',
    placeholder: {},
    expects: 'a color { r, g, b }',
    read: readColor,
    write: writeColor
  },
  VECTOR: {
    type: 'POINT',
    dataType: 'VECTOR',
    field: 'vectorValue',
    placeholder: { vectorValue: { x: 0, y: 0 } },
    expects: 'a point { x, y }',
    read: (stored) => {
      const parsed = v.safeParse(vectorSchema, stored)
      return parsed.success ? { x: parsed.output.x, y: parsed.output.y } : undefined
    },
    // A point takes the place of a value with more than one, as Figma keeps only its place.
    write: (value) => {
      const record = object(value)
      return record && finite(record, 'x', 'y') ? { x: record.x, y: record.y } : null
    }
  },
  LINE: {
    type: 'LINE',
    dataType: 'LINE',
    field: 'lineValue',
    placeholder: { lineValue: { a: { x: 0, y: 0 }, b: { x: 0, y: 0 } } },
    expects: 'a line { x, y, x2, y2 }',
    read: (stored) => {
      const line = v.safeParse(v.object({ a: vectorSchema, b: vectorSchema }), stored)
      if (!line.success) return undefined
      const { a, b } = line.output
      return { x: a.x, y: a.y, x2: b.x, y2: b.y }
    },
    write: (value) => {
      const record = object(value)
      if (!record || !finite(record, 'x', 'y', 'x2', 'y2')) return null
      return { a: { x: record.x, y: record.y }, b: { x: record.x2, y: record.y2 } }
    }
  },
  CIRCLE: {
    type: 'CIRCLE',
    dataType: 'CIRCLE',
    field: 'circleValue',
    placeholder: { circleValue: { center: { x: 0, y: 0 }, radius: 0 } },
    expects: 'a circle { x, y, radius }',
    read: (stored) => {
      const circle = v.safeParse(v.object({ center: vectorSchema, radius: v.number() }), stored)
      if (!circle.success) return undefined
      const { center, radius } = circle.output
      return { x: center.x, y: center.y, radius }
    },
    write: (value) => {
      const record = object(value)
      if (!record || !finite(record, 'x', 'y', 'radius') || 'angle' in record) return null
      return { center: { x: record.x, y: record.y }, radius: record.radius }
    }
  },
  CIRCLE_POINT: {
    type: 'CIRCLE_POINT',
    dataType: 'CIRCLE_POINT',
    field: 'circlePointValue',
    placeholder: { circlePointValue: { center: { x: 0, y: 0 }, radius: 0, angle: 0 } },
    expects: 'a circle point { x, y, radius, angle }',
    read: (stored) => {
      const circle = v.safeParse(
        v.object({ center: vectorSchema, radius: v.number(), angle: v.number() }),
        stored
      )
      if (!circle.success) return undefined
      const { center, radius, angle } = circle.output
      return { x: center.x, y: center.y, radius, angle }
    },
    write: (value) => {
      const record = object(value)
      if (!record || !finite(record, 'x', 'y', 'radius', 'angle')) return null
      return { center: { x: record.x, y: record.y }, radius: record.radius, angle: record.angle }
    }
  },
  COLOR_POINT: {
    type: 'COLOR_POINT',
    dataType: 'COLOR_POINT',
    field: 'colorPointValue',
    placeholder: { colorPointValue: { point: { x: 0, y: 0 }, color: colorData({ ...BLACK }) } },
    expects: 'a color point { x, y, color }',
    read: (stored) => {
      const parsed = v.safeParse(
        v.object({ point: vectorSchema, color: variableDataSchema }),
        stored
      )
      const color = parsed.success ? readColor(parsed.output.color.value?.colorValue) : undefined
      if (!parsed.success || !color) return undefined
      return { x: parsed.output.point.x, y: parsed.output.point.y, color }
    },
    write: (value) => {
      const record = object(value)
      const color = record ? writeColor(record.color) : null
      if (!record || !finite(record, 'x', 'y') || !color) return null
      return { point: { x: record.x, y: record.y }, color: colorData(color) }
    }
  },
  GRADIENT: {
    type: 'GRADIENT',
    dataType: 'GRADIENT',
    field: 'gradientValue',
    placeholder: { gradientValue: { stops: [] } },
    expects: 'a gradient { stops }',
    read: (stored) => {
      const gradient = v.safeParse(
        v.object({ stops: v.array(v.object({ position: v.number(), color: variableDataSchema })) }),
        stored
      )
      if (!gradient.success) return undefined
      const stops = gradient.output.stops.map((stop) => ({
        position: stop.position,
        color: readColor(stop.color.value?.colorValue)
      }))
      return stops.every((stop) => stop.color)
        ? {
            stops: stops.map(({ position, color }) => ({
              position,
              color: color ?? { ...BLACK }
            }))
          }
        : undefined
    },
    write: (value) => {
      const record = object(value)
      if (!record || !Array.isArray(record.stops)) return null
      const stops = record.stops.map((stop: unknown) => {
        const parsed = v.safeParse(v.object({ position: v.number(), color: v.unknown() }), stop)
        const color = parsed.success ? writeColor(parsed.output.color) : null
        return parsed.success && color
          ? { position: parsed.output.position, color: colorData(color) }
          : null
      })
      return stops.every((stop) => stop !== null) ? { stops } : null
    }
  }
}

/** Kiwi's names of the property types the plugin API names otherwise or reads no value for. */
const UNREADABLE_TYPES: Partial<Record<string, FigmaShaderPropertyType>> = {
  IMAGE: 'IMAGE',
  INSTANCE_SWAP: 'INSTANCE_SWAP',
  SLOT: 'SLOT'
}

const definitionSchema = v.object({
  id: guidSchema,
  name: v.string(),
  type: v.string(),
  isDeleted: v.optional(v.boolean()),
  description: v.optional(v.string()),
  initialValue: v.optional(v.record(v.string(), v.unknown())),
  varValue: v.optional(variableDataSchema)
})

/** One property a Figma shader's definition declares. */
export interface ShaderProperty {
  /** The property's id as the plugin API keys it, `<session>:<local>`. */
  id: string
  name: string
  type: FigmaShaderPropertyType
  description?: string
  /** How its values read and write; null for a type whose values the plugin API cannot set. */
  kind: PropertyKind | null
  /** Its default as the plugin API reads it, when it has one. */
  defaultValue?: Value
}

/** The properties the definition `node` declares, in the order it lists them. */
export function shaderProperties(node: SceneNode): ShaderProperty[] {
  const defs = effectiveFigmaRawNodeFields(node).componentPropDefs
  return (Array.isArray(defs) ? defs : []).flatMap((def): ShaderProperty[] => {
    const parsed = v.safeParse(definitionSchema, def)
    if (!parsed.success || parsed.output.isDeleted) return []
    const { id, name, type, description, initialValue, varValue } = parsed.output
    const kind = KINDS[type] ?? null
    const pluginType = kind?.type ?? UNREADABLE_TYPES[type]
    if (!pluginType) return []
    const stored = (varValue?.value ?? initialValue)?.[kind?.field ?? '']
    const defaultValue = kind ? kind.read(stored) : undefined
    return [
      {
        id: guidToString(id),
        name,
        type: pluginType,
        kind,
        ...(description && { description }),
        ...(defaultValue !== undefined && { defaultValue })
      }
    ]
  })
}

/** The plugin API's description of `property`. */
export function propertyDefinition(property: ShaderProperty): FigmaShaderPropertyDefinition {
  return {
    name: property.name,
    type: property.type,
    ...(property.defaultValue !== undefined && {
      defaultValue: structuredClone(property.defaultValue)
    }),
    ...(property.description && { description: property.description })
  }
}

const aliasValueSchema = v.object({
  alias: v.union([
    v.object({ guid: guidSchema }),
    v.object({ assetRef: v.object({ key: v.string() }) })
  ])
})

/** The variable an assignment binds a property to, as the plugin API reads it, or null. */
function boundVariable(graph: SceneGraph, stored: unknown): Alias | null {
  const parsed = v.safeParse(aliasValueSchema, stored)
  if (!parsed.success) return null
  const reference = parsed.output.alias
  if ('guid' in reference) return { type: 'VARIABLE_ALIAS', id: guidToString(reference.guid) }
  const variable = [...graph.variables.values()].find((item) => item.key === reference.assetRef.key)
  return variable ? { type: 'VARIABLE_ALIAS', id: variable.id } : null
}

const assignmentSchema = v.object({ defID: guidSchema, varValue: v.optional(variableDataSchema) })

/**
 * Each property's value as the plugin API reads it: what `assignments` set, a bound variable as
 * its aliasSchema, and the definition's default for the rest. A property with no value reads as none.
 */
export function readShaderProperties(
  graph: SceneGraph,
  properties: readonly ShaderProperty[],
  assignments: readonly unknown[] | undefined
): Record<string, unknown> {
  const assigned = new Map<string, Record<string, unknown> | undefined>()
  for (const assignment of assignments ?? []) {
    const parsed = v.safeParse(assignmentSchema, assignment)
    if (parsed.success)
      assigned.set(guidToString(parsed.output.defID), parsed.output.varValue?.value)
  }
  const result: Record<string, unknown> = {}
  for (const property of properties) {
    const stored = assigned.get(property.id)
    const bound = stored ? boundVariable(graph, stored) : null
    const value =
      bound ??
      (stored && property.kind ? property.kind.read(stored[property.kind.field]) : undefined)
    const read = value ?? property.defaultValue
    if (read !== undefined) result[property.id] = structuredClone(read)
  }
  return result
}

/** Figma's message for a value of the wrong kind for `property`. */
export function wrongKind(property: ShaderProperty): string {
  return `Property "${property.id}" expects ${property.kind?.expects ?? 'a value it can take'}`
}

/**
 * The assignment Figma writes for `value` set on `property`, or null for a value of another kind:
 * the property's id, a placeholder of its kind, and the value, or the variable it is bound to.
 */
export function shaderAssignment(
  graph: SceneGraph,
  method: string,
  property: ShaderProperty,
  value: Value
) {
  const { kind } = property
  if (!kind) return null
  const id = stringToGuid(property.id)
  const bound = v.safeParse(aliasSchema, value)
  if (bound.success) {
    if (!graph.variables.has(bound.output.id)) throw new Error(`in ${method}: Variable not found`)
    return {
      defID: id,
      value: structuredClone(kind.placeholder),
      varValue: {
        value: { alias: variableAlias(graph, bound.output.id) },
        dataType: 'ALIAS',
        resolvedDataType: kind.dataType
      }
    }
  }
  const stored = kind.write(value)
  if (stored === null) return null
  return {
    defID: id,
    value: structuredClone(kind.placeholder),
    varValue: {
      value: { [kind.field]: stored },
      dataType: kind.dataType,
      resolvedDataType: kind.dataType
    }
  }
}
