import { isEmptyObject, isEqual, omit } from 'es-toolkit'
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
import { layerPath } from '@open-pencil/scene-graph/behaviours'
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
  /** The styles last rendered, by layer path, so a layer that looks the same is not styled again. */
  styles?: Map<string, Record<string, string | undefined>>
  /** The timeline the layers' motion plays on, while a presentation plays one. */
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
  if (isEmptyObject(supported) && !element.motion?.smoothed)
    return { style: plain, motion: element.motion }
  const supports = typeof CSS !== 'undefined' && CSS.supports(CORNER_SHAPE_SUPPORT)
  if (!supports) return { style: plain, motion: element.motion }
  return { style: { ...plain, ...supported }, motion: element.motion?.smoothed ?? element.motion }
}

/** `style`, or the equal one its layer was last rendered with, which Vue then leaves alone. */
function sameStyle(
  { styles }: IslandRenderContext,
  path: string,
  style: Record<string, string | undefined>
): Record<string, string | undefined> {
  const last = styles?.get(path)
  if (last && isEqual(last, style)) return last
  styles?.set(path, style)
  return style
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
  // A layer with motion is handed to the timeline once it is in the page, and let go after.
  const played =
    timeline && motion
      ? {
          ref: (found: unknown) =>
            timeline.register(path, found instanceof Element ? found : null, motion)
        }
      : {}
  return h(
    tag,
    {
      ...attrs,
      ...linkProps(tag),
      key: path,
      'data-layer': path,
      style: sameStyle(context, path, style),
      ...played,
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
  const played =
    timeline && motion
      ? {
          ref: (found: unknown) =>
            timeline.register(key, found instanceof Element ? found : null, motion)
        }
      : {}
  return h(carrier.tagName, { ...carrier.attrs, key, style, ...played })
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
  // What a layer draws inside its own element, such as an icon's paths, is no control of its own.
  const role = node.sourceSceneNodeId ? context.roles.get(path) : undefined
  const base = (override?: ElementOverride) => renderElement(context, node, path, override)
  return role ? wrapRole(context, role, node, base) : base()
}
