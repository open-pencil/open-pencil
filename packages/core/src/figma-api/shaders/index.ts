import * as v from 'valibot'

import type { Effect, Fill, SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { isFigmaShaderPaint } from '@open-pencil/scene-graph/paints'
import { isFigmaShaderEffect } from '@open-pencil/scene-graph/shaders'

import { invalid } from '#core/figma-api/validation'

import {
  heldShaderById,
  heldShaderEffect,
  heldShaderLookup,
  heldShaderPaint,
  heldShaderReading,
  heldShaders
} from './held'
import {
  importLibraryShader,
  isLibraryShaderId,
  libraryShaderEffect,
  libraryShaderEffectReading,
  libraryShaderPaint,
  libraryShaderPaintReading,
  libraryShaders
} from './library'
import type {
  FigmaShader,
  FigmaShaderEffect,
  FigmaShaderPaint,
  ShaderEffectTarget,
  ShaderFieldSite,
  ShaderSite,
  ShaderWrites
} from './types'

export { heldShaderId } from './held'
export { SHADER_PRESET_ID } from './library'
export type { FigmaShaderPropertyDefinition, FigmaShaderPropertyType } from './properties'
export type * from './types'

/**
 * Every shader a script can apply here: those the document holds the definitions of, as Figma's
 * typings describe the list, and OpenPencil's own, the `shaders` library's components.
 */
export async function listAvailableShaders(graph: SceneGraph): Promise<FigmaShader[]> {
  return [...heldShaders(graph), ...(await libraryShaders())]
}

/** The shader `id` names, ready to apply. */
export async function importShaderById(graph: SceneGraph, id: unknown): Promise<FigmaShader> {
  if (typeof id !== 'string') {
    throw new TypeError(
      `in importShaderById: Property "importShaderById" failed validation: Expected string, received ${id === null ? 'null' : typeof id}`
    )
  }
  const shader = (await importLibraryShader(id)) ?? heldShaderById(graph, id)
  if (!shader)
    throw new Error(`Unknown shader id "${id}". Expected an id from figma.listAvailableShaders().`)
  return shader
}

/**
 * Where a list of paints is set: the document, and the layer whose shader paints the new ones may
 * take the place of. Without a layer, as in a text range, only Figma's shaders are taken.
 */
export interface ShaderPaintTarget {
  writes: ShaderWrites
  node?: SceneNode
  paints?: readonly Fill[]
}

/** A script's shader paint as a scene paint: one of OpenPencil's shaders, or a held Figma one. */
export function sceneShaderPaint(
  paint: { id: string; properties?: unknown },
  base: Pick<Fill, 'visible' | 'opacity' | 'blendMode'>,
  site: ShaderFieldSite,
  target: ShaderPaintTarget
): Fill {
  if (!isLibraryShaderId(paint.id)) return heldShaderPaint(target.writes.graph, paint, base, site)
  if (!target.node)
    throw invalid(
      site.method,
      `SHADER paints are not supported at [${site.index}].type`,
      site.property
    )
  return libraryShaderPaint(
    paint,
    base,
    site,
    { node: target.node, paints: target.paints ?? [] },
    target.writes
  )
}

/** A script's shader effect as a scene effect, as {@link sceneShaderPaint} takes paints. */
export function sceneShaderEffect(
  effect: { id: string; properties?: unknown; visible: boolean },
  site: ShaderSite,
  target: ShaderEffectTarget
): Effect {
  if (isLibraryShaderId(effect.id))
    return libraryShaderEffect(effect, site, target.node, target.writes)
  return heldShaderEffect(target.writes.graph, effect, site)
}

const shaderEffectSchema = v.strictObject({
  type: v.literal('SHADER'),
  id: v.string(),
  visible: v.boolean(),
  properties: v.optional(v.unknown()),
  // Figma reads a shader's property types back here and takes the field unchanged.
  propertyMetadata: v.optional(v.unknown())
})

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
 * Reads a node's shader paints and effects as the plugin API does: OpenPencil's by their presets,
 * Figma's by the definitions the document holds. A paint or effect naming a definition the
 * document lacks reads as null, and so does any other.
 */
export function shaderReader(graph: SceneGraph) {
  const lookup = heldShaderLookup(graph)
  return {
    paint(node: SceneNode, paint: Fill): FigmaShaderPaint | null {
      const reading =
        libraryShaderPaintReading(node, paint) ??
        (isFigmaShaderPaint(paint) ? heldShaderReading(graph, lookup, paint) : null)
      if (!reading) return null
      return {
        type: 'SHADER',
        ...reading,
        visible: paint.visible,
        opacity: paint.opacity,
        blendMode: paint.blendMode ?? 'NORMAL'
      }
    },
    effect(node: SceneNode, effect: Effect): FigmaShaderEffect | null {
      const reading =
        libraryShaderEffectReading(node, effect) ??
        (isFigmaShaderEffect(effect) ? heldShaderReading(graph, lookup, effect) : null)
      return reading ? { type: 'SHADER', ...reading, visible: effect.visible } : null
    }
  }
}

export type ShaderReader = ReturnType<typeof shaderReader>
