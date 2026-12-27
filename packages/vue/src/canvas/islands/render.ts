import { omit } from 'es-toolkit'
import { h, type VNode } from 'vue'

import {
  BUTTON_RESET,
  CORNER_SHAPE_SUPPORT,
  HEADING_RESET,
  isShadowCarrier,
  splitSupported,
  type ControlModel,
  type ControlRole,
  type DesignElement,
  type DesignNode,
  type LayerMotion
} from '@open-pencil/dom-css/export'
import type { SceneGraph } from '@open-pencil/scene-graph'
import { findLayerByPath, layerPath } from '@open-pencil/scene-graph/behaviours'
import { timelineFrame } from '@open-pencil/scene-graph/motion'
import { shaderOfPaint } from '@open-pencil/scene-graph/shaders'

import { wrapRole } from './controls'
import IslandShader from './IslandShader.vue'
import type { IslandState } from './state'
import type { IslandTimeline } from './timeline'
import { layerTransition } from './transition'

export interface IslandRenderContext {
  /** The island's layers in their current states. */
  graph: SceneGraph
  rootId: string
  controls: ReadonlyMap<string, ControlModel>
  roles: ReadonlyMap<string, ControlRole>
  state: IslandState
  /** Each control's transition declarations by its layer path; empty while motion is off. */
  transitions: ReadonlyMap<string, Record<string, string>>
  /**
   * Layers kept where they are but not shown, by ID, as a presentation holds back a layer its
   * build has not brought on or has taken off: they take no pointer or focus.
   */
  hidden?: ReadonlySet<string>
  /** Plays the layers' motion on their frames' timelines, while something plays them. */
  timeline?: IslandTimeline
}

/** What a layer the timeline plays leaves to it: its CSS animation and its own turn. */
const PLAYED_BY_TIMELINE = ['animation', 'transform', 'rotate']

/** How a role's wrapper changes the element it wraps. */
/** What a tag a part renders as styles of its own, cleared so the part keeps the design's look. */
const TAG_RESETS: Readonly<Record<string, Record<string, string>>> = {
  button: BUTTON_RESET,
  h3: HEADING_RESET
}

const tagReset = (tag: string | undefined) => (tag ? TAG_RESETS[tag] : undefined)

export interface ElementOverride {
  tag?: string
  style?: Record<string, string | undefined>
  props?: Record<string, unknown>
  /** Style properties the wrapping component sets itself, removed from the design's. */
  omit?: readonly string[]
  children?: () => (VNode | string)[]
}

/**
 * A text's link opens in a new tab, as in Figma's prototype view, so following it never takes
 * the editor away from the document.
 */
const linkProps = (tag: string): Record<string, string> =>
  tag === 'a' ? { target: '_blank', rel: 'noopener noreferrer' } : {}

/** The image a layer's shader fill shows: its first fill's, as the projection reads it. */
function shaderImage(element: DesignElement): string | undefined {
  const node = element.sourceSceneNode
  const fill = node?.fills.at(0)
  return node && fill ? (shaderOfPaint(node, fill)?.image ?? undefined) : undefined
}

/**
 * A layer's style and motion as this browser draws them, smoothed corners included where it has
 * `corner-shape`.
 */
function drawn(element: DesignElement): {
  style: Record<string, string>
  motion: LayerMotion | undefined
} {
  const { plain, supported } = splitSupported(element.inlineStyle)
  const supports = typeof CSS !== 'undefined' && CSS.supports(CORNER_SHAPE_SUPPORT)
  if (!supports) return { style: plain, motion: element.motion }
  return { style: { ...plain, ...supported }, motion: element.motion?.smoothed ?? element.motion }
}

/** The frame whose timeline the layer at `path` plays on: in a section, each frame has its own. */
function playedFrame({ graph, rootId }: IslandRenderContext, path: string): string {
  const node = findLayerByPath(graph, rootId, path)
  const frame = node && timelineFrame(graph, node)
  return frame && graph.isWithin(frame.id, rootId) ? frame.id : rootId
}

/** Gives the timeline an element of the layer at `path` while it is in the page. */
function playedElement(
  context: IslandRenderContext,
  key: string,
  path: string,
  motion?: LayerMotion
) {
  const { timeline } = context
  if (!timeline?.playing || !motion) return {}
  const frameId = playedFrame(context, path)
  return {
    ref: (found: unknown) =>
      timeline.register(key, found instanceof Element ? found : null, motion, frameId)
  }
}

/** Render an element as the design draws it, with a role's changes applied. */
export function renderElement(
  context: IslandRenderContext,
  element: DesignElement,
  path: string,
  override: ElementOverride = {}
): VNode {
  // Omitted properties are removed, not cleared: a Reka part that renders through this element
  // sets them, and an `undefined` here would override it.
  const { style: own, motion } = drawn(element)
  const timeline = motion && context.timeline?.playing ? context.timeline : undefined
  const omitted = new Set([...(override.omit ?? []), ...(timeline ? PLAYED_BY_TIMELINE : [])])
  const style = Object.fromEntries(
    Object.entries({
      ...tagReset(override.tag),
      ...own,
      // A layer keeps its element through a state change, so its new look eases in.
      ...layerTransition(context.transitions, path),
      ...override.style
    }).filter(([key]) => !omitted.has(key))
  )
  if (element.sourceSceneNodeId && context.hidden?.has(element.sourceSceneNodeId))
    style.visibility = 'hidden'
  const carriers = () =>
    element.children.flatMap((child, index) =>
      child.type === 'element' && isShadowCarrier(child)
        ? [renderShadowCarrier(context, child, path, index)]
        : []
    )
  const layers =
    override.children ??
    (() =>
      element.children
        .filter((child) => !isShadowCarrier(child))
        .map((child) => renderNode(context, child, path)))
  const content = () => [...carriers(), ...layers()]
  // A shader fill plays behind the content, whatever draws the content, from the canvas's own
  // player for the image its paint shows.
  const image = element.shader ? shaderImage(element) : undefined
  const children = () => [
    ...(image
      ? [h(IslandShader, { key: `${path}\0shader`, image, frame: element.shader?.frame })]
      : []),
    ...content()
  ]
  const { 'data-open-pencil-node-id': _id, ...attrs } = element.attrs
  const tag = override.tag ?? element.tagName
  return h(
    tag,
    {
      ...attrs,
      ...linkProps(tag),
      key: path,
      'data-layer': path,
      style,
      ...playedElement(context, path, path, motion),
      ...override.props
    },
    children()
  )
}

function renderShadowCarrier(
  context: IslandRenderContext,
  carrier: DesignElement,
  layerPath: string,
  index: number
): VNode {
  const key = `${layerPath}\0shadow${index}`
  const { style: own, motion } = drawn(carrier)
  const timeline = motion && context.timeline?.playing ? context.timeline : undefined
  const style = omit(
    { ...own, ...layerTransition(context.transitions, layerPath) },
    timeline ? PLAYED_BY_TIMELINE : []
  )
  return h(carrier.tagName, {
    ...carrier.attrs,
    key,
    style,
    ...playedElement(context, key, layerPath, motion)
  })
}

/** Render a projected layer: as designed, or as the control it is part of. */
export function renderNode(
  context: IslandRenderContext,
  node: DesignNode,
  parentPath: string
): VNode | string {
  if (node.type === 'text') return node.text
  const path = node.sourceSceneNodeId
    ? layerPath(context.graph, context.rootId, node.sourceSceneNodeId)
    : parentPath
  const role = context.roles.get(path)
  const base = (override?: ElementOverride) => renderElement(context, node, path, override)
  return role ? wrapRole(context, role, node, base) : base()
}
