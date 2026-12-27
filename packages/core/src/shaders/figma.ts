import { effectiveFigmaRawNodeFields } from '@open-pencil/fig'
import type { FigmaShaderFields, SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { isFigmaShaderPaint } from '@open-pencil/scene-graph/paints'
import { isFigmaShaderEffect } from '@open-pencil/scene-graph/shaders'

export interface ShaderReference {
  id?: string
  key?: string
  version?: string
}

/**
 * One key for a shader's library key and version, for matching definitions inside OpenPencil. Not
 * the id scripts see, which `heldShaderId` writes.
 */
export const shaderAssetKey = (key: string, version = ''): string => `${key}\n${version}`

/** A string field of a Figma record that OpenPencil keeps as it came. */
export function rawString(node: SceneNode, field: string): string | undefined {
  const value = effectiveFigmaRawNodeFields(node)[field]
  return typeof value === 'string' ? value : undefined
}

function definitionAssetKey(node: SceneNode): string | undefined {
  const key = rawString(node, 'key')
  return key === undefined ? undefined : shaderAssetKey(key, rawString(node, 'version'))
}

/** The library shaders a document already holds the definitions of. */
export function heldShaderAssets(graph: SceneGraph): Set<string> {
  const held = new Set<string>()
  for (const node of graph.getAllNodes()) {
    const key = node.type === 'CODE_COMPONENT' ? definitionAssetKey(node) : undefined
    if (key !== undefined) held.add(key)
  }
  return held
}

/** The definition a Figma shader paint or effect names, by its library key or its Figma ID. */
export function figmaShaderReference(fields: FigmaShaderFields): ShaderReference | null {
  if (fields.customEffectAssetRef) return fields.customEffectAssetRef
  return fields.customEffectId === undefined ? null : { id: fields.customEffectId }
}

/**
 * The shaders a layer names: in its fills and strokes, its text decorations' fills, its text
 * ranges' and vector regions' fills, and its Figma shader effects.
 */
function shaderReferences(node: SceneNode): ShaderReference[] {
  return [
    ...[
      ...node.fills,
      ...node.strokes,
      ...node.textDecorationFills,
      ...node.styleRuns.flatMap((run) => [
        ...(run.style.fills ?? []),
        ...(run.style.textDecorationFills ?? [])
      ]),
      ...(node.vectorNetwork?.regions.flatMap((region) => region.fills ?? []) ?? [])
    ].filter(isFigmaShaderPaint),
    ...node.effects.filter(isFigmaShaderEffect)
  ].flatMap((shader) => figmaShaderReference(shader) ?? [])
}

/** A Figma shader's definition node with its library key and version. */
export interface HeldShaderDefinition {
  node: SceneNode
  key: string
  version: string
}

/** Where a document's Figma shader definitions are found. */
export interface FigmaShaderDefinitions {
  /** Each definition with a library key, in document order. */
  held: HeldShaderDefinition[]
  /**
   * The definitions a reference names: by library key and version, or by the Figma ID a paint read
   * from a file names it by. A reference without a version takes the unversioned definition, or the
   * key's only one, as a file's references resolve. Definitions pasted from other files can share
   * that ID, and an ID alone cannot tell which one the paint means, so it finds every one.
   */
  find(reference: ShaderReference): SceneNode[]
}

/** The Figma shader definitions `graph` holds. */
export function figmaShaderDefinitions(graph: SceneGraph): FigmaShaderDefinitions {
  const byKey = new Map<string, Map<string, SceneNode>>()
  const byId = new Map<string, SceneNode[]>()
  const held: HeldShaderDefinition[] = []
  const addId = (id: string, node: SceneNode) => byId.set(id, [...(byId.get(id) ?? []), node])
  for (const node of graph.getAllNodes()) {
    if (node.type !== 'CODE_COMPONENT') continue
    const key = rawString(node, 'key')
    if (key !== undefined) {
      const version = rawString(node, 'version') ?? ''
      const versions = byKey.get(key) ?? new Map<string, SceneNode>()
      versions.set(version, node)
      byKey.set(key, versions)
      held.push({ node, key, version })
    }
    addId(node.id, node)
    if (node.source.id && node.source.id !== node.id) addId(node.source.id, node)
  }
  const byAsset = (key: string, version: string | undefined): SceneNode | undefined => {
    const versions = byKey.get(key)
    if (version) return versions?.get(version)
    const only = versions?.size === 1 ? [...versions.values()][0] : undefined
    return versions?.get('') ?? only
  }
  return {
    held,
    find(reference) {
      if (reference.key === undefined) return byId.get(reference.id ?? '') ?? []
      const definition = byAsset(reference.key, reference.version)
      return definition ? [definition] : []
    }
  }
}

/**
 * Finds the shader definitions a layer names, so a copy carries each to Figma beside the layer, as
 * an instance carries its component.
 */
export function shaderDefinitionFinder(graph: SceneGraph): (node: SceneNode) => SceneNode[] {
  const definitions = figmaShaderDefinitions(graph)
  return (node) => shaderReferences(node).flatMap((reference) => definitions.find(reference))
}
