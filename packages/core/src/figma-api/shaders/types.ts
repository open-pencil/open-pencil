import type { Fill, SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import type { ShaderPaint } from '@open-pencil/scene-graph/shaders'

import type { FigmaShaderPropertyDefinition } from './properties'

/** A shader as `figma.listAvailableShaders` and `figma.importShaderById` give it. */
export interface FigmaShader {
  readonly id: string
  readonly name: string
  readonly type: 'fill' | 'effect'
  readonly imported: boolean
  readonly propertyDefinitions?: { readonly [defId: string]: FigmaShaderPropertyDefinition }
}

/**
 * A shader paint as the plugin API reads it: its shader's id, the values of the shader's
 * properties keyed by their ids, and what each property is.
 */
export interface FigmaShaderPaint {
  readonly type: 'SHADER'
  readonly id: string
  /** Left out where Figma reads a shader by its id alone, as in a text range's fills. */
  readonly properties?: Readonly<Record<string, unknown>>
  readonly propertyMetadata?: { readonly [defId: string]: FigmaShaderPropertyDefinition }
  readonly visible: boolean
  readonly opacity: number
  readonly blendMode: NonNullable<Fill['blendMode']>
}

/** A shader effect as the plugin API reads it, as a {@link FigmaShaderPaint} reads. */
export interface FigmaShaderEffect {
  readonly type: 'SHADER'
  readonly id: string
  readonly properties: Readonly<Record<string, unknown>>
  readonly propertyMetadata?: { readonly [defId: string]: FigmaShaderPropertyDefinition }
  readonly visible: boolean
}

/** Where a shader is applied, which decides the messages and the kind it must be. */
export interface ShaderSite {
  index: number
  method: string
  kind: 'fill' | 'effect'
}

/** Where a shader is applied with the field a script sets, which Figma's messages name. */
export interface ShaderFieldSite extends ShaderSite {
  property: string
}

/**
 * The document a list of paints or effects a script sets goes into, and the entries of OpenPencil's
 * shaders it brings with it.
 */
export interface ShaderWrites {
  graph: SceneGraph
  shaders: ShaderPaint[]
}

/** Where a layer's shader effects are written: the layer, and the entries they bring. */
export interface ShaderEffectTarget {
  node: SceneNode
  writes: ShaderWrites
}
