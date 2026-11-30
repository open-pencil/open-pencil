import * as v from 'valibot'

import type { Effect, Fill, SceneNode } from '@open-pencil/scene-graph'
import {
  createShaderEffect,
  createShaderPaint,
  shaderOfEffect,
  shaderOfPaint,
  shaderPresetSchema,
  type ShaderPreset
} from '@open-pencil/scene-graph/shaders'

import {
  loadedShaderCatalog,
  loadShaderCatalog,
  shaderEffectLabel,
  type ShaderDefinition,
  type ShaderPropControl
} from '#core/shaders'

import type { FigmaShaderPropertyDefinition, FigmaShaderPropertyType } from './properties'
import type { FigmaShader, FigmaShaderEffect, ShaderSite, ShaderWrites } from './types'

/**
 * OpenPencil's own shaders are the `shaders` library's components, named `openpencil.<Type>`,
 * such as `openpencil.Aurora`; `openpencil.preset` takes a whole preset, several components
 * stacked, as its `properties`. Their properties are the components' props, keyed by name and
 * holding the library's own values: positions from 0 to 1 and colours as CSS strings.
 */
const SHADER_ID_PREFIX = 'openpencil.'
export const SHADER_PRESET_ID = `${SHADER_ID_PREFIX}preset`

/** Whether `id` names one of OpenPencil's own shaders. */
export const isLibraryShaderId = (id: string) => id.startsWith(SHADER_ID_PREFIX)

/** The plugin API's types of the library's props that a script can set as Figma's are set. */
const PROPERTY_TYPES: Partial<Record<ShaderPropControl['kind'], FigmaShaderPropertyType>> = {
  range: 'NUMBER',
  color: 'COLOR',
  select: 'TEXT',
  text: 'TEXT',
  checkbox: 'BOOLEAN',
  position: 'POINT',
  stops: 'GRADIENT'
}

function propertyDefinitions(
  definition: ShaderDefinition
): Record<string, FigmaShaderPropertyDefinition> {
  return Object.fromEntries(
    definition.props.flatMap((prop) => {
      const type = PROPERTY_TYPES[prop.kind]
      return type
        ? [[prop.key, { name: prop.label, type, defaultValue: structuredClone(prop.default) }]]
        : []
    })
  )
}

function figmaShader(definition: ShaderDefinition): FigmaShader {
  return {
    id: `${SHADER_ID_PREFIX}${definition.name}`,
    name: shaderEffectLabel(definition.name),
    type: definition.filter ? 'effect' : 'fill',
    imported: true,
    propertyDefinitions: propertyDefinitions(definition)
  }
}

/** OpenPencil's own shaders: the `shaders` library's components. */
export async function libraryShaders(): Promise<FigmaShader[]> {
  return (await loadShaderCatalog()).map(figmaShader)
}

/**
 * The library shader `id` names, ready to apply, or null for an id naming none: the library is
 * loaded, which applying one needs, as Figma needs a shader imported first.
 */
export async function importLibraryShader(id: string): Promise<FigmaShader | null> {
  if (!isLibraryShaderId(id)) return null
  const catalog = await loadShaderCatalog()
  const definition = catalog.find((item) => item.name === id.slice(SHADER_ID_PREFIX.length))
  return definition ? figmaShader(definition) : null
}

const propertiesSchema = v.record(v.string(), v.unknown())

/**
 * The preset a script's shader `id` and `properties` describe. Throws Figma's messages for an id
 * that names no shader and for a library not loaded yet, which `figma.importShaderById` loads.
 */
function shaderPreset(id: string, properties: Record<string, unknown>, site: ShaderSite) {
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
  if (!definition)
    throw new Error(
      `in ${site.method}: Invalid shader id "${id}". Expected an id from figma.listAvailableShaders().`
    )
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

/**
 * A script's paint with one of OpenPencil's shaders as a scene paint, its preset added to
 * `writes`. A paint taking the place of one of `previous`'s shader paints keeps its image, so its
 * frame shows until the new one is drawn.
 */
export function libraryShaderPaint(
  paint: { id: string; properties?: unknown },
  base: Pick<Fill, 'visible' | 'opacity' | 'blendMode'>,
  site: ShaderSite,
  previous: { node: SceneNode; paints: readonly Fill[] },
  writes: ShaderWrites
): Fill {
  const preset = shaderPreset(paint.id, v.parse(propertiesSchema, paint.properties ?? {}), site)
  const replaced = previous.paints.at(site.index)
  const existing = replaced ? shaderOfPaint(previous.node, replaced) : null
  const { paint: created, shader } =
    existing && replaced
      ? { paint: replaced, shader: { image: existing.image, preset } }
      : createShaderPaint(preset)
  writes.shaders.push(shader)
  return { ...created, ...base }
}

/** A script's effect with one of OpenPencil's shaders as a scene effect, as paints are taken. */
export function libraryShaderEffect(
  effect: { id: string; properties?: unknown; visible: boolean },
  site: ShaderSite,
  previous: SceneNode,
  writes: ShaderWrites
): Effect {
  const preset = shaderPreset(effect.id, v.parse(propertiesSchema, effect.properties ?? {}), site)
  const replaced = previous.effects.at(site.index)
  const existing = replaced ? shaderOfEffect(previous, replaced) : null
  const { effect: created, shader } =
    existing && replaced
      ? { effect: replaced, shader: { image: existing.image, preset } }
      : createShaderEffect(preset)
  writes.shaders.push(shader)
  return { ...created, visible: effect.visible }
}

type ShaderReading = Pick<FigmaShaderEffect, 'id' | 'properties' | 'propertyMetadata'>

/**
 * The id, properties, and property definitions a preset reads as: one plain component by its type,
 * any other whole. Definitions are read once the library is loaded.
 */
function shaderReading(preset: ShaderPreset): ShaderReading {
  // A preset holds at least one component.
  const [only, ...rest] = preset.components
  const { components: _components, ...extra } = preset
  const plain =
    rest.length === 0 &&
    Object.keys(extra).length === 0 &&
    only.id === undefined &&
    only.children === undefined
  if (!plain) return { id: SHADER_PRESET_ID, properties: structuredClone(preset) }
  const definition = loadedShaderCatalog()?.find((item) => item.name === only.type)
  return {
    id: `${SHADER_ID_PREFIX}${only.type}`,
    properties: structuredClone(only.props ?? {}),
    ...(definition && { propertyMetadata: propertyDefinitions(definition) })
  }
}

/** `paint` of `node` as the plugin API reads it when it draws one of OpenPencil's shaders. */
export function libraryShaderPaintReading(node: SceneNode, paint: Fill): ShaderReading | null {
  const shader = shaderOfPaint(node, paint)
  return shader ? shaderReading(shader.preset) : null
}

/** `effect` of `node` as the plugin API reads it when it draws one of OpenPencil's shaders. */
export function libraryShaderEffectReading(node: SceneNode, effect: Effect): ShaderReading | null {
  const shader = shaderOfEffect(node, effect)
  return shader ? shaderReading(shader.preset) : null
}
