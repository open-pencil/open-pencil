import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js'
import { omit } from 'es-toolkit'

import type { SceneGraph } from '../graph'
import type { ComponentPropertyReference, OwnContent, SceneNode } from '../types'
import { isInstanceLayerId } from './layer-ids'

const CONTENT_FIELDS = { TEXT: 'text', VISIBLE: 'visible' } as const

function contentOf(layer: SceneNode, reference: ComponentPropertyReference): string | undefined {
  if (reference.field === 'TEXT') {
    return layer.type === 'TEXT' ? layer.text : undefined
  }
  return reference.field === 'VISIBLE' ? String(layer.visible) : undefined
}

function contentDigest(content: string): string {
  return bytesToHex(sha256(utf8ToBytes(content)))
}

const checkedContent = new WeakMap<OwnContent, { content: string; matches: boolean }>()

/** Every copy of a layer asks this on every sync, so the last answer is kept. */
function stillOwnContent(ownContent: OwnContent, content: string): boolean {
  const checked = checkedContent.get(ownContent)
  if (checked?.content === content) {
    return checked.matches
  }
  const matches = contentDigest(content) === ownContent.digest
  checkedContent.set(ownContent, { content, matches })
  return matches
}

function componentAround(graph: SceneGraph, layer: SceneNode): SceneNode | undefined {
  if (!layer.parentId) {
    return undefined
  }
  const holder = graph.closest(
    layer.parentId,
    ({ type }) => type === 'COMPONENT' || type === 'INSTANCE'
  )
  return holder?.type === 'COMPONENT' ? holder : undefined
}

function defaultOf(
  graph: SceneGraph,
  component: SceneNode,
  propertyId: string
): string | undefined {
  const parent = component.parentId ? graph.getNode(component.parentId) : undefined
  const set = parent?.type === 'COMPONENT_SET' ? parent : undefined
  return [set, component]
    .flatMap((owner) => owner?.componentPropertyDefinitions ?? [])
    .find((definition) => definition.id === propertyId)?.defaultValue
}

function ownContentOf(
  graph: SceneGraph,
  layer: SceneNode,
  reference: ComponentPropertyReference
): OwnContent | undefined {
  if (reference.field !== 'TEXT' && reference.field !== 'VISIBLE') {
    return undefined
  }
  if (Object.hasOwn(layer.boundVariables, CONTENT_FIELDS[reference.field])) {
    return undefined
  }
  const component = componentAround(graph, layer)
  const value = contentOf(layer, reference)
  if (!component || value === undefined) {
    return undefined
  }
  const shown = defaultOf(graph, component, reference.propertyId)
  if (shown === undefined || shown === value) {
    return undefined
  }
  return { componentId: component.id, digest: contentDigest(value) }
}

export function recordOwnContent(
  graph: SceneGraph,
  layers: readonly SceneNode[],
  showsDefault: (layer: SceneNode, propertyId: string) => boolean = () => true
): void {
  for (const layer of layers) {
    if (isInstanceLayerId(layer.id)) {
      continue
    }
    const references = layer.componentPropertyReferences.map((reference) => {
      const ownContent = showsDefault(layer, reference.propertyId)
        ? ownContentOf(graph, layer, reference)
        : undefined
      return ownContent ? { ...reference, ownContent } : reference
    })
    if (references.some(({ ownContent }) => ownContent)) {
      layer.componentPropertyReferences = references
    }
  }
}

export function defaultOverOwnContent(
  graph: SceneGraph,
  layer: SceneNode,
  reference: ComponentPropertyReference
): string | undefined {
  if (reference.ownContent === undefined) {
    return undefined
  }
  const component = componentAround(graph, layer)
  if (component?.id !== reference.ownContent.componentId) {
    return undefined
  }
  const content = contentOf(layer, reference)
  if (content === undefined || !stillOwnContent(reference.ownContent, content)) {
    return undefined
  }
  return defaultOf(graph, component, reference.propertyId)
}

export function hasOwnContent(layer: SceneNode): boolean {
  return layer.componentPropertyReferences.some(({ ownContent }) => ownContent !== undefined)
}

/** The layer's references without what they remember of it, for a copy or a reader outside. */
export function referencesWithoutOwnContent(layer: SceneNode): ComponentPropertyReference[] {
  return hasOwnContent(layer)
    ? layer.componentPropertyReferences.map(({ propertyId, field }) => ({ propertyId, field }))
    : layer.componentPropertyReferences
}

/**
 * The layer's references as a library publishes them: what they remember of the layer reduced to
 * whether instances without a value show a default the layer itself does not.
 */
export function publishedReferences(
  graph: SceneGraph,
  layer: SceneNode
): ComponentPropertyReference[] {
  return layer.componentPropertyReferences.map((reference) => {
    const published = omit(reference, ['ownContent'])
    const shown = defaultOverOwnContent(graph, layer, reference)
    return shown === undefined || shown === contentOf(layer, reference)
      ? published
      : { ...published, showsDefault: true }
  })
}

/** Has layers copied from a library remember what they show where it published `showsDefault`. */
export function rememberPublishedContent(graph: SceneGraph, layerIds: Iterable<string>): void {
  for (const id of layerIds) {
    const layer = graph.getNode(id)
    if (!layer?.componentPropertyReferences.some(({ showsDefault }) => showsDefault)) {
      continue
    }
    const component = componentAround(graph, layer)
    graph.updateNode(id, {
      componentPropertyReferences: layer.componentPropertyReferences.map(
        ({ showsDefault, ...reference }) => {
          const content = contentOf(layer, reference)
          return showsDefault && component && content !== undefined
            ? {
                ...reference,
                ownContent: { componentId: component.id, digest: contentDigest(content) }
              }
            : reference
        }
      )
    })
  }
}

/** The references of a layer copied along with its component, whose copy `copyOf` names. */
export function copiedReferences(
  references: ComponentPropertyReference[],
  copyOf: (componentId: string) => string
): ComponentPropertyReference[] {
  return references.map(({ ownContent, ...reference }) =>
    ownContent
      ? { ...reference, ownContent: { ...ownContent, componentId: copyOf(ownContent.componentId) } }
      : reference
  )
}

/** The reference as a copy of the layer in another document or place names it. */
export function transferredReference(
  { field, ownContent }: ComponentPropertyReference,
  propertyId: string,
  copiedNodes: ReadonlyMap<string, string>
): ComponentPropertyReference {
  const componentId = ownContent && copiedNodes.get(ownContent.componentId)
  return {
    propertyId,
    field,
    ...(componentId && { ownContent: { ...ownContent, componentId } })
  }
}
