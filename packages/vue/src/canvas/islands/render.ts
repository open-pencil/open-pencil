import { h, type VNode } from 'vue'

import {
  BUTTON_RESET,
  HEADING_RESET,
  type ControlModel,
  type ControlRole,
  type DesignElement,
  type DesignNode
} from '@open-pencil/dom-css/export'
import type { SceneGraph } from '@open-pencil/scene-graph'
import { layerPath } from '@open-pencil/scene-graph/behaviours'
import { shaderOfPaint } from '@open-pencil/scene-graph/shaders'

import { wrapRole } from './controls'
import IslandShader from './IslandShader.vue'
import type { IslandState } from './state'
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
}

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

/** Render an element as the design draws it, with a role's changes applied. */
export function renderElement(
  context: IslandRenderContext,
  element: DesignElement,
  path: string,
  override: ElementOverride = {}
): VNode {
  // Omitted properties are removed, not cleared: a Reka part that renders through this element
  // sets them, and an `undefined` here would override it.
  const omitted = new Set(override.omit)
  const style = Object.fromEntries(
    Object.entries({
      ...tagReset(override.tag),
      ...element.inlineStyle,
      // A layer keeps its element through a state change, so its new look eases in.
      ...layerTransition(context.transitions, path),
      ...override.style
    }).filter(([key]) => !omitted.has(key))
  )
  if (element.sourceSceneNodeId && context.hidden?.has(element.sourceSceneNodeId))
    style.visibility = 'hidden'
  const content =
    override.children ?? (() => element.children.map((child) => renderNode(context, child, path)))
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
    { ...attrs, ...linkProps(tag), key: path, 'data-layer': path, style, ...override.props },
    children()
  )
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
