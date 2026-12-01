import { sortBy } from 'es-toolkit/array'
import * as v from 'valibot'

import type {
  Effect,
  FigmaShaderFields,
  Fill,
  SceneGraph,
  SceneNode
} from '@open-pencil/scene-graph'
import { BLACK } from '@open-pencil/scene-graph/constants'

import {
  figmaShaderDefinitions,
  figmaShaderReference,
  rawString,
  type FigmaShaderDefinitions,
  type HeldShaderDefinition
} from '#core/shaders/figma'

import {
  propertyDefinition,
  readShaderProperties,
  shaderAssignment,
  parseShaderPropertyValue,
  shaderProperties,
  wrongKind,
  type FigmaShaderPropertyDefinition
} from './properties'
import type { FigmaShader, ShaderFieldSite, ShaderSite } from './types'

/**
 * A Figma shader's id in the plugin API: its library key and version, which is empty for a
 * definition saved without one.
 */
export const heldShaderId = ({ key, version }: { key: string; version?: string }) =>
  `${key}/${version ?? ''}`

/** Whether a definition draws a fill or changes what it is given, as an effect. */
function shaderType(node: SceneNode): FigmaShader['type'] | null {
  const type = rawString(node, 'codeObjectType')
  if (type === 'CUSTOM_FILL') return 'fill'
  if (type === 'CUSTOM_EFFECT') return 'effect'
  return null
}

function propertyDefinitions(node: SceneNode) {
  return Object.fromEntries(
    shaderProperties(node).map((property) => [property.id, propertyDefinition(property)])
  )
}

/**
 * A definition's name. Figma writes none in the file, naming its shaders from its library, so a
 * definition read from a file takes its type for a name (`convert.ts`) and lists as "Shader".
 */
function shaderName(node: SceneNode): string {
  return node.name === node.type ? 'Shader' : node.name
}

/** A shader the document holds the definition of, as the plugin API lists it. */
function heldShader(definition: HeldShaderDefinition): FigmaShader | null {
  const type = shaderType(definition.node)
  if (!type) return null
  return {
    id: heldShaderId(definition),
    name: shaderName(definition.node),
    type,
    imported: true,
    propertyDefinitions: propertyDefinitions(definition.node)
  }
}

/** The Figma shaders `graph` holds the definitions of, each once. */
export function heldShaders(graph: SceneGraph): FigmaShader[] {
  const seen = new Set<string>()
  return figmaShaderDefinitions(graph).held.flatMap((definition) => {
    const shader = heldShader(definition)
    if (!shader || seen.has(shader.id)) return []
    seen.add(shader.id)
    return [shader]
  })
}

/** The held shader `id` names, by its key and exact version, or null. */
export function heldShaderById(graph: SceneGraph, id: string): FigmaShader | null {
  const definition = figmaShaderDefinitions(graph).held.find((item) => heldShaderId(item) === id)
  return definition ? heldShader(definition) : null
}

/** The shadow fields Figma writes on every shader effect, which a shader effect never uses. */
const HELD_EFFECT_FIELDS = {
  color: { r: 0, g: 0, b: 0, a: 0.25 },
  offset: { x: 0, y: 4 },
  radius: 4,
  spread: 0,
  blendMode: 'NORMAL',
  showShadowBehindNode: false
} as const satisfies Partial<Effect>

const propertiesSchema = v.record(v.string(), v.unknown())

/**
 * The assignments a script's `properties` make for the held shader `id`, checked as Figma checks
 * them: every value against the shapes a property can take, the shader against what `site` takes,
 * then each property's id and kind. Left-out properties keep the definition's defaults.
 */
function heldAssignments(
  graph: SceneGraph,
  id: string,
  properties: unknown,
  site: ShaderFieldSite
) {
  const values = Object.entries(v.parse(propertiesSchema, properties ?? {})).map(
    ([key, value]) =>
      [
        key,
        parseShaderPropertyValue(value, site.method, site.property, [site.index, 'properties', key])
      ] as const
  )
  const definition = figmaShaderDefinitions(graph).held.find((item) => heldShaderId(item) === id)
  if (!definition || shaderType(definition.node) !== site.kind)
    throw new Error(
      `in ${site.method}: Invalid shader id "${id}". Expected an id from figma.listAvailableShaders().`
    )
  const declared = shaderProperties(definition.node)
  const assignments = values.map(([key, value]) => {
    const property = declared.find((item) => item.id === key)
    if (!property)
      throw new Error(
        `in ${site.method}: Unknown CUSTOM ${site.kind} property id "${key}". Expected an id from the ${site.kind}'s propertyDefinitions.`
      )
    const assignment = shaderAssignment(graph, site.method, property, value)
    if (!assignment) throw new Error(`in ${site.method}: ${wrongKind(property)}`)
    return assignment
  })
  // Figma writes them in the order of their ids.
  return {
    definition,
    assignments: sortBy(assignments, [(item) => item.defID.sessionID, (item) => item.defID.localID])
  }
}

/** A script's paint with a held Figma shader as a scene paint. */
export function heldShaderPaint(
  graph: SceneGraph,
  paint: { id: string; properties?: unknown },
  base: Pick<Fill, 'visible' | 'opacity' | 'blendMode'>,
  site: ShaderFieldSite
): Fill {
  const { definition, assignments } = heldAssignments(graph, paint.id, paint.properties, site)
  return {
    type: 'CUSTOM',
    // Figma's shader paints have no colour; this one is never drawn.
    color: { ...BLACK },
    ...base,
    customEffectAssetRef: { key: definition.key, version: definition.version },
    componentPropAssignments: assignments
  }
}

/** A script's effect with a held Figma shader as a scene effect. */
export function heldShaderEffect(
  graph: SceneGraph,
  effect: { id: string; properties?: unknown; visible: boolean },
  site: ShaderSite
): Effect {
  const { definition, assignments } = heldAssignments(graph, effect.id, effect.properties, {
    ...site,
    property: 'effects'
  })
  return {
    type: 'SHADER',
    ...structuredClone(HELD_EFFECT_FIELDS),
    visible: effect.visible,
    customEffectAssetRef: { key: definition.key, version: definition.version },
    componentPropAssignments: assignments
  }
}

/**
 * Where a node's Figma shader paints and effects find their definitions, looked up once the first
 * one asks, since finding them walks the document.
 */
export function heldShaderLookup(graph: SceneGraph) {
  let definitions: FigmaShaderDefinitions | null = null
  return (fields: FigmaShaderFields) => {
    const reference = figmaShaderReference(fields)
    if (!reference) return null
    definitions ??= figmaShaderDefinitions(graph)
    const node = definitions.find(reference).at(0)
    if (!node) return null
    const key = reference.key ?? rawString(node, 'key')
    // A reference without a version names whichever version the document holds.
    const version = (reference.key ? reference.version : undefined) ?? rawString(node, 'version')
    return key === undefined ? null : { node, id: heldShaderId({ key, version }) }
  }
}

export type HeldShaderLookup = ReturnType<typeof heldShaderLookup>

/** What a held shader paint or effect reads as: its id, its properties, and their definitions. */
interface HeldReading {
  id: string
  properties: Record<string, unknown>
  propertyMetadata: Record<string, FigmaShaderPropertyDefinition>
}

/**
 * A Figma shader paint's or effect's shader as the plugin API reads it, or null when the document
 * lacks its definition.
 */
export function heldShaderReading(
  graph: SceneGraph,
  lookup: HeldShaderLookup,
  fields: FigmaShaderFields
): HeldReading | null {
  const found = lookup(fields)
  if (!found) return null
  const declared = shaderProperties(found.node)
  return {
    id: found.id,
    properties: readShaderProperties(graph, declared, fields.componentPropAssignments),
    propertyMetadata: Object.fromEntries(
      declared.map((property) => [property.id, propertyDefinition(property)])
    )
  }
}
