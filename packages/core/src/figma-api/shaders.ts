import * as v from 'valibot'

import type { Effect, Fill, SceneNode } from '@open-pencil/scene-graph'
import {
  createShaderEffect,
  createShaderPaint,
  shaderOfEffect,
  shaderOfPaint,
  shaderPresetSchema,
  type ShaderPaint,
  type ShaderPreset
} from '@open-pencil/scene-graph/shaders'

import {
  loadedShaderCatalog,
  loadShaderCatalog,
  shaderEffectLabel,
  type ShaderDefinition,
  type ShaderPropControl
} from '#core/shaders'

import { invalid } from './validation'

/**
 * OpenPencil's own shaders are the `shaders` library's components, named `openpencil.<Type>`,
 * such as `openpencil.Aurora`; `openpencil.preset` takes a whole preset, several components
 * stacked, as its `properties`.
 */
const SHADER_ID_PREFIX = 'openpencil.'
export const SHADER_PRESET_ID = `${SHADER_ID_PREFIX}preset`

type ShaderPropertyType = 'BOOLEAN' | 'TEXT' | 'NUMBER' | 'COLOR' | 'POINT' | 'GRADIENT'

export interface FigmaShaderPropertyDefinition {
  readonly name: string
  readonly type: ShaderPropertyType
  readonly defaultValue?: unknown
}

/** A shader as `figma.listAvailableShaders` and `figma.importShaderById` give it. */
export interface FigmaShader {
  readonly id: string
  readonly name: string
  readonly type: 'fill' | 'effect'
  readonly imported: boolean
  readonly propertyDefinitions?: { readonly [defId: string]: FigmaShaderPropertyDefinition }
}

/**
 * A shader paint or effect as the plugin API reads OpenPencil's: its component's props as the
 * library holds them, positions from 0 to 1 and colours as CSS strings, keyed by the props' names.
 */
export interface FigmaShaderPaint {
  readonly type: 'SHADER'
  readonly id: string
  readonly properties: Readonly<Record<string, unknown>>
  readonly visible: boolean
  readonly opacity: number
  readonly blendMode: NonNullable<Fill['blendMode']>
}

export interface FigmaShaderEffect {
  readonly type: 'SHADER'
  readonly id: string
  readonly properties: Readonly<Record<string, unknown>>
  readonly visible: boolean
}

/** The plugin API's types of the library's props that a script can set as Figma's are set. */
const PROPERTY_TYPES: Partial<Record<ShaderPropControl['kind'], ShaderPropertyType>> = {
  range: 'NUMBER',
  color: 'COLOR',
  select: 'TEXT',
  text: 'TEXT',
  checkbox: 'BOOLEAN',
  position: 'POINT',
  stops: 'GRADIENT'
}

function figmaShader(definition: ShaderDefinition): FigmaShader {
  const propertyDefinitions = Object.fromEntries(
    definition.props.flatMap((prop) => {
      const type = PROPERTY_TYPES[prop.kind]
      return type
        ? [[prop.key, { name: prop.label, type, defaultValue: structuredClone(prop.default) }]]
        : []
    })
  )
  return {
    id: `${SHADER_ID_PREFIX}${definition.name}`,
    name: shaderEffectLabel(definition.name),
    type: definition.filter ? 'effect' : 'fill',
    imported: true,
    propertyDefinitions
  }
}

/** Every shader a script can apply here: the `shaders` library's components. */
export async function listAvailableShaders(): Promise<FigmaShader[]> {
  return (await loadShaderCatalog()).map(figmaShader)
}

/** Figma's message for an id that names no available shader. */
const unknownShader = (id: string) =>
  `Unknown shader id "${id}". Expected an id from figma.listAvailableShaders().`

/**
 * The shader `id` names, ready to apply: the library is loaded, which applying a shader needs, as
 * Figma needs a shader imported first.
 */
export async function importShaderById(id: unknown): Promise<FigmaShader> {
  if (typeof id !== 'string') {
    throw new TypeError(
      `in importShaderById: Property "importShaderById" failed validation: Expected string, received ${id === null ? 'null' : typeof id}`
    )
  }
  const catalog = await loadShaderCatalog()
  const definition = id.startsWith(SHADER_ID_PREFIX)
    ? catalog.find((item) => item.name === id.slice(SHADER_ID_PREFIX.length))
    : undefined
  if (!definition) throw new Error(unknownShader(id))
  return figmaShader(definition)
}

/** Where a shader is applied, which decides the messages and the kind it must be. */
export interface ShaderSite {
  index: number
  method: string
  kind: 'fill' | 'effect'
}

const propertiesSchema = v.record(v.string(), v.unknown())

/**
 * The preset a script's shader `id` and `properties` describe. Throws Figma's messages for an id
 * that names no shader and for a library not loaded yet, which `figma.importShaderById` loads.
 */
function shaderPreset(id: string, properties: Record<string, unknown>, site: ShaderSite) {
  const invalid = new Error(
    `in ${site.method}: Invalid shader id "${id}". Expected an id from figma.listAvailableShaders().`
  )
  if (!id.startsWith(SHADER_ID_PREFIX)) throw invalid
  if (id === SHADER_PRESET_ID) {
    const preset = v.safeParse(shaderPresetSchema, properties)
    if (!preset.success)
      throw new Error(
        `in ${site.method}: ${SHADER_PRESET_ID} takes a preset { components: [...] } as its properties at [${site.index}].properties`
      )
    return preset.output
  }
  const catalog = loadedShaderCatalog()
  if (!catalog)
    throw new Error(
      `in ${site.method}: Shader not imported. Call figma.importShaderById(id) first.`
    )
  const definition = catalog.find((item) => item.name === id.slice(SHADER_ID_PREFIX.length))
  if (!definition) throw invalid
  if ((site.kind === 'effect') !== definition.filter) {
    throw new Error(
      `in ${site.method}: Shader "${id}" is ${definition.filter ? 'an effect' : 'a fill'}, applied in ${definition.filter ? 'effects' : 'fills or strokes'} at [${site.index}].id`
    )
  }
  const known = new Set(definition.props.map((prop) => prop.key))
  const unknown = Object.keys(properties).find((key) => !known.has(key))
  if (unknown !== undefined)
    throw new Error(
      `in ${site.method}: Shader "${id}" has no property "${unknown}" at [${site.index}].properties`
    )
  const props = structuredClone(properties)
  return {
    components: [{ type: definition.name, ...(Object.keys(props).length > 0 && { props }) }]
  }
}

/** Collects the shader entries a list of paints or effects a script sets brings with it. */
export interface ShaderWrites {
  shaders: ShaderPaint[]
}

const shaderEffectSchema = v.strictObject({
  type: v.literal('SHADER'),
  id: v.string(),
  visible: v.boolean(),
  properties: v.optional(v.unknown()),
  // Figma reads a shader's property types back here and takes the field unchanged.
  propertyMetadata: v.optional(v.unknown())
})

/** Where a layer's shader effects are written: the layer, and the entries they bring. */
export interface ShaderEffectTarget {
  node: SceneNode
  writes: ShaderWrites
}

/** Figma's words for what is wrong with the shader effect at `index`. */
function shaderEffectProblem(issue: v.BaseIssue<unknown>, index: number): string {
  const key = v.getDotPath(issue) ?? ''
  if (issue.input === undefined) return `Required value missing at [${index}].${key}`
  if (issue.type === 'strict_object') return `Unrecognized key: "${key}" at index ${index}`
  return `${issue.message} at [${index}].${key}`
}

/**
 * The shader effects in `value` by their index, checked as Figma checks them, each replaced in
 * the list returned by an effect the other checks pass over, so their messages keep the indexes.
 */
export function separateShaderEffects(value: unknown, method: string) {
  const shaders = new Map<number, v.InferOutput<typeof shaderEffectSchema>>()
  if (!Array.isArray(value)) return { shaders, rest: value }
  const rest = value.map((effect, index) => {
    if (!v.is(v.object({ type: v.literal('SHADER') }), effect)) return effect
    const parsed = v.safeParse(shaderEffectSchema, effect)
    if (!parsed.success) {
      const [issue] = parsed.issues
      throw invalid(method, shaderEffectProblem(issue, index), 'effects')
    }
    shaders.set(index, parsed.output)
    return { type: 'LAYER_BLUR', radius: 0, visible: true }
  })
  return { shaders, rest }
}

/**
 * A script's shader paint as a scene paint, its preset added to `writes`. A paint taking the place
 * of one of `node`'s shader paints keeps its image, so its frame shows until the new one is drawn.
 */
export function sceneShaderPaint(
  paint: { id: string; properties?: Record<string, unknown> },
  base: Pick<Fill, 'visible' | 'opacity' | 'blendMode'>,
  site: ShaderSite,
  previous: { node: SceneNode; paints: readonly Fill[] } | null,
  writes: ShaderWrites
): Fill {
  const preset = shaderPreset(paint.id, v.parse(propertiesSchema, paint.properties ?? {}), site)
  const replaced = previous?.paints.at(site.index)
  const existing = previous && replaced ? shaderOfPaint(previous.node, replaced) : null
  const { paint: created, shader } = existing
    ? {
        paint: replaced ?? createShaderPaint(preset).paint,
        shader: { image: existing.image, preset }
      }
    : createShaderPaint(preset)
  writes.shaders.push(shader)
  return { ...created, ...base }
}

/** A script's shader effect as a scene effect, its preset added to `writes`. */
export function sceneShaderEffect(
  effect: { id: string; properties?: Record<string, unknown>; visible: boolean },
  site: ShaderSite,
  previous: SceneNode | null,
  writes: ShaderWrites
): Effect {
  const preset = shaderPreset(effect.id, v.parse(propertiesSchema, effect.properties ?? {}), site)
  const replaced = previous?.effects.at(site.index)
  const existing = previous && replaced ? shaderOfEffect(previous, replaced) : null
  const { effect: created, shader } =
    existing && replaced
      ? { effect: replaced, shader: { image: existing.image, preset } }
      : createShaderEffect(preset)
  writes.shaders.push(shader)
  return { ...created, visible: effect.visible }
}

/** The id and properties a preset reads as: one plain component by its type, any other whole. */
function shaderReading(preset: ShaderPreset): Pick<FigmaShaderPaint, 'id' | 'properties'> {
  // A preset holds at least one component.
  const [only, ...rest] = preset.components
  const { components: _components, ...extra } = preset
  const plain =
    rest.length === 0 &&
    Object.keys(extra).length === 0 &&
    only.id === undefined &&
    only.children === undefined
  if (plain)
    return { id: `${SHADER_ID_PREFIX}${only.type}`, properties: structuredClone(only.props ?? {}) }
  return { id: SHADER_PRESET_ID, properties: structuredClone(preset) }
}

/** `paint` of `node` as the plugin API reads it when it draws a shader, null otherwise. */
export function figmaShaderPaint(node: SceneNode, paint: Fill): FigmaShaderPaint | null {
  const shader = shaderOfPaint(node, paint)
  if (!shader) return null
  return {
    type: 'SHADER',
    ...shaderReading(shader.preset),
    visible: paint.visible,
    opacity: paint.opacity,
    blendMode: paint.blendMode ?? 'NORMAL'
  }
}

/** `effect` of `node` as the plugin API reads a Shader effect, null for any other. */
export function figmaShaderEffect(node: SceneNode, effect: Effect): FigmaShaderEffect | null {
  const shader = shaderOfEffect(node, effect)
  if (!shader) return null
  return { type: 'SHADER', ...shaderReading(shader.preset), visible: effect.visible }
}
