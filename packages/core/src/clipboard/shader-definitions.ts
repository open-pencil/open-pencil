import { effectiveFigmaRawNodeFields } from '@open-pencil/fig'
import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { isFigmaShaderPaint } from '@open-pencil/scene-graph/paints'
import { isFigmaShaderEffect } from '@open-pencil/scene-graph/shaders'

interface ShaderReference {
  id?: string
  key?: string
  version?: string
}

/** One key for a shader's library key and version. */
export const shaderAssetKey = (key: string, version = ''): string => `${key}\n${version}`

function rawString(node: SceneNode, field: string): string | undefined {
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

/**
 * The shaders a layer names: in its fills and strokes, its text decorations' fills, its text
 * ranges' and vector regions' fills, and its Figma shader effects.
 */
function shaderReferences(node: SceneNode): ShaderReference[] {
  const references: ShaderReference[] = []
  for (const shader of [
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
  ]) {
    if (shader.customEffectAssetRef) references.push(shader.customEffectAssetRef)
    else if (shader.customEffectId) references.push({ id: shader.customEffectId })
  }
  return references
}

/**
 * Finds the shader definitions a layer names, so a copy carries each to Figma beside the layer, as
 * an instance carries its component. A definition is found by its library key and version, or by
 * the Figma ID a paint read from a file names it by. A reference without a version takes the
 * unversioned definition, or the key's only one, as a file's references resolve. Definitions pasted
 * from other files can share that ID, and an ID alone cannot tell which one the paint means, so it
 * finds every one.
 */
export function shaderDefinitionFinder(graph: SceneGraph): (node: SceneNode) => SceneNode[] {
  const byKey = new Map<string, Map<string, SceneNode>>()
  const byId = new Map<string, SceneNode[]>()
  const addId = (id: string, node: SceneNode) => byId.set(id, [...(byId.get(id) ?? []), node])
  for (const node of graph.getAllNodes()) {
    if (node.type !== 'CODE_COMPONENT') continue
    const key = rawString(node, 'key')
    if (key !== undefined) {
      const versions = byKey.get(key) ?? new Map<string, SceneNode>()
      versions.set(rawString(node, 'version') ?? '', node)
      byKey.set(key, versions)
    }
    addId(node.id, node)
    if (node.source.id && node.source.id !== node.id) addId(node.source.id, node)
  }
  if (byId.size === 0) return () => []
  const byAsset = (key: string, version: string | undefined): SceneNode | undefined => {
    const versions = byKey.get(key)
    if (version) return versions?.get(version)
    const only = versions?.size === 1 ? [...versions.values()][0] : undefined
    return versions?.get('') ?? only
  }
  return (node) =>
    shaderReferences(node).flatMap((reference) => {
      if (reference.key === undefined) return byId.get(reference.id ?? '') ?? []
      const definition = byAsset(reference.key, reference.version)
      return definition ? [definition] : []
    })
}
