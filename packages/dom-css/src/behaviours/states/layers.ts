import {
  sceneNodeToDesignDocument,
  type ProjectionServices,
  type SceneGraphToDesignOptions
} from '#dom-css/export/projection'
import { isShadowCarrier } from '#dom-css/shadow-carrier'
import { scriptedStyle, whenSupported } from '#dom-css/supports'
import type { DesignElement, DesignNode, DesignText } from '#dom-css/types'
import { omit } from 'es-toolkit/object'

import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import {
  behaviourOwner,
  layerPath,
  partBinding,
  readBehaviour
} from '@open-pencil/scene-graph/behaviours'
import { readIcon } from '@open-pencil/scene-graph/icons'
import { instanceMainComponent } from '@open-pencil/scene-graph/instances'
import { instanceSlotFrames, slotPropertyId } from '@open-pencil/scene-graph/slots'

import type { StateElement } from './types'

/** A variant's projected layer, keyed so the same layer matches across variants. */
export interface VariantLayer {
  type: 'element'
  key: string
  kind: string | undefined
  name: string
  element: DesignElement
  children: Array<VariantLayer | DesignText>
}

/** What Motion plays in place of the stylesheet: the animation and the layer's turn. */
const MOTION_PLAYED = ['animation', 'transform', 'rotate']

/** Where the set places a variant, which is not the component's own style. */
export const PLACEMENT = ['position', 'left', 'top', 'right', 'bottom', 'inset']

function textContent(element: DesignElement): string | null {
  const texts = element.children.filter((child): child is DesignText => child.type === 'text')
  return texts.length > 0 ? texts.map((text) => text.text).join('') : null
}

/**
 * The path of the layer an element draws, which every variant shares: its key without what tells
 * layers drawn differently at that path apart, their kind and their words.
 */
export const elementPath = (element: Pick<StateElement, 'key'>): string =>
  element.key.split('\0')[0] ?? ''

/**
 * What a layer draws other than its own box: an instance of a component (of any of its set's
 * variants), or an icon. Undefined for any other layer.
 */
export function layerKind(graph: SceneGraph, node: SceneNode | undefined): string | undefined {
  if (!node) return undefined
  if (node.type === 'INSTANCE') {
    const main = instanceMainComponent(graph, node)
    const owner = main && behaviourOwner(graph, main)
    return `instance ${owner?.id ?? ''}`
  }
  const icon = readIcon(node)
  return icon ? `icon ${icon.name}` : undefined
}

interface LayerPlace {
  segment: string
  name?: string
}

function shadowCarrierName(variant: SceneNode, owner: DesignElement): string {
  const layer = owner.sourceSceneNodeId === variant.id ? undefined : owner.sourceSceneNode
  return layer ? `${layer.name} shadow` : 'shadow'
}

function placesAmongTheirKind(
  variant: SceneNode,
  owner: DesignElement
): [DesignNode, LayerPlace][] {
  let layers = 0
  let shadows = 0
  return owner.children.map((child) => {
    if (isShadowCarrier(child)) {
      return [
        child,
        {
          segment: `#shadow${shadows++}`,
          name: shadowCarrierName(variant, owner)
        }
      ]
    }
    return [child, { segment: `~${layers++}` }]
  })
}

function variantLayers(
  graph: SceneGraph,
  variant: SceneNode,
  element: DesignElement,
  key: string
): Array<VariantLayer | DesignText> {
  return placesAmongTheirKind(variant, element).map(([child, place]) =>
    variantLayer(graph, variant, child, key, place)
  )
}

function variantLayer(
  graph: SceneGraph,
  variant: SceneNode,
  node: DesignNode,
  parentKey: string,
  { segment, name }: LayerPlace
): VariantLayer | DesignText {
  if (node.type === 'text') return node
  const source = node.sourceSceneNodeId
  const path = source ? layerPath(graph, variant.id, source) : `${parentKey}/${segment}`
  const text = textContent(node)
  const kind = layerKind(graph, node.sourceSceneNode)
  // A label that reads differently in a variant is a different layer, shown by its state, and
  // so is a layer drawn as another component or icon, or as one instead of its own box, and a
  // canvas that plays another animation.
  const key = [
    path,
    ...(kind ? [kind] : []),
    ...(text === null ? [] : [text]),
    ...(node.lottie === undefined ? [] : [node.lottie])
  ].join('\0')
  return {
    type: 'element',
    key,
    kind,
    name: node.sourceSceneNode?.name ?? name ?? node.tagName,
    element: node,
    children: variantLayers(graph, variant, node, key)
  }
}

/**
 * The tab panels a variant draws hidden behind the first. The generated tabs show each when its
 * tab is chosen, so they are projected as drawn.
 */
function tabPanels(graph: SceneGraph, variant: SceneNode): Set<string> {
  const owner = behaviourOwner(graph, variant)
  const behaviour = owner && readBehaviour(owner)
  const propertyId = behaviour?.kind === 'tabs' ? partBinding(behaviour, 'panels') : undefined
  const panels = propertyId
    ? instanceSlotFrames(graph, variant).find((frame) => slotPropertyId(frame) === propertyId)
    : undefined
  return new Set(panels?.childIds)
}

/**
 * The layers of a variant a boolean property shows or hides, which are projected however the
 * variant draws them, since the generated component shows them from its prop.
 */
function visibilityBound(graph: SceneGraph, variant: SceneNode): Set<string> {
  const bound = new Set<string>()
  const visit = (node: SceneNode) => {
    for (const child of graph.getChildren(node.id)) {
      if (child.componentPropertyReferences.some((item) => item.field === 'VISIBLE'))
        bound.add(child.id)
      if (child.type !== 'INSTANCE') visit(child)
    }
  }
  visit(variant)
  return bound
}

/** A variant projected to DOM, without where the set places it. */
export function projectVariant(
  graph: SceneGraph,
  variant: SceneNode,
  {
    vectorElement,
    lottieFile,
    ownStackingContexts,
    plainShadowLayers
  }: ProjectionServices &
    Pick<SceneGraphToDesignOptions, 'ownStackingContexts' | 'plainShadowLayers'> = {}
): VariantLayer | null {
  const document = sceneNodeToDesignDocument(graph, variant.id, {
    includeSourceIds: false,
    vectorElement,
    lottieFile,
    ownStackingContexts,
    plainShadowLayers,
    shown: new Set([...tabPanels(graph, variant), ...visibilityBound(graph, variant)])
  })
  const root = document.children.at(0)
  if (root?.type !== 'element') return null
  const style = root.inlineStyle ?? {}
  // Absolutely placed layers inside still need the root as their containing block.
  root.inlineStyle = {
    ...omit(style, PLACEMENT),
    ...(style.position ? { position: 'relative' } : {})
  }
  return {
    type: 'element',
    key: '',
    kind: undefined,
    name: variant.name,
    element: root,
    children: variantLayers(graph, variant, root, '')
  }
}

/** Every layer of a projected variant by key. */
export function layersByKey(
  root: VariantLayer,
  into = new Map<string, VariantLayer>()
): Map<string, VariantLayer> {
  into.set(root.key, root)
  for (const child of root.children) if (child.type === 'element') layersByKey(child, into)
  return into
}

/** A merged layer starting from a variant's layer, with that layer's style as its base. */
export function stateElement(layer: VariantLayer): StateElement {
  const { motion } = layer.element
  return {
    type: 'element',
    key: layer.key,
    kind: layer.kind,
    name: layer.name,
    tagName: layer.element.tagName,
    attrs: { ...layer.element.attrs },
    // A layer the Motion library plays leaves its turn to Motion. No layer keeps a CSS
    // animation: a component plays motion with Motion, and writes no `@keyframes` for one to name.
    base: motion
      ? omit(scriptedStyle(layer.element.inlineStyle, motion), MOTION_PLAYED)
      : omit({ ...layer.element.inlineStyle }, ['animation', whenSupported('animation')]),
    rules: [],
    shader: layer.element.shader,
    ...(layer.element.lottie !== undefined && { lottie: layer.element.lottie }),
    ...(motion && { motion }),
    children: layer.children.map((child) => (child.type === 'text' ? child : stateElement(child)))
  }
}

function hideAtRest(element: StateElement, hidden: Set<StateElement>): void {
  element.base = { ...element.base, display: 'none' }
  hidden.add(element)
  for (const child of element.children) if (child.type === 'element') hideAtRest(child, hidden)
}

/**
 * Adds the layers only `variant` draws to the merged tree, after the sibling they follow
 * there. Each keeps the style this variant draws it with, hidden at rest, and is recorded in
 * `hidden` so the variants that draw it show it again.
 */
export function mergeVariant(
  into: StateElement,
  variant: VariantLayer,
  hidden: Set<StateElement>
): void {
  let previous = -1
  for (const child of variant.children) {
    if (child.type === 'text') continue
    const index = into.children.findIndex(
      (item) => item.type === 'element' && item.key === child.key
    )
    const existing = into.children.at(index)
    if (index !== -1 && existing?.type === 'element') {
      mergeVariant(existing, child, hidden)
      previous = index
      continue
    }
    const added = stateElement(child)
    hideAtRest(added, hidden)
    previous += 1
    into.children.splice(previous, 0, added)
  }
}

/** Every element of the merged tree, root first. */
/** Whether `inner` is a layer below `outer`, which `outer` then tests itself to hold. */
export const holdsLayer = (outer: StateElement, inner: StateElement) =>
  outer !== inner && allElements(outer).includes(inner)

export function allElements(root: StateElement, into: StateElement[] = []): StateElement[] {
  into.push(root)
  for (const child of root.children) if (child.type === 'element') allElements(child, into)
  return into
}

/** The element of `root`'s tree whose children hold `element`, if any. */
export function parentOf(root: StateElement, element: StateElement): StateElement | undefined {
  return allElements(root).find((item) => item.children.includes(element))
}

/** Puts `next` where `current` is in `root`'s tree. */
export function replaceElement(
  root: StateElement,
  current: StateElement,
  next: StateElement
): void {
  const parent = parentOf(root, current)
  if (parent) parent.children = parent.children.map((child) => (child === current ? next : child))
}
