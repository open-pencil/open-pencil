// Where a prototype is as it plays: the screens visited, the overlays open over the last one, and
// the move between two of them, by the rules of Figma's player (desktop 126).
import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import {
  DEFAULT_OVERLAY,
  type InteractionTransition,
  type LinkAction,
  type OverlaySettings
} from '@open-pencil/scene-graph/interactions'
import { compareOrderKeys } from '@open-pencil/scene-graph/order-keys'
import type { Size, Vector } from '@open-pencil/scene-graph/primitives'
import { transitionFrames, type SlideFrame } from '@open-pencil/scene-graph/slides'
import {
  easingPosition,
  easingSeconds,
  resolveMotion,
  type ResolvedMotion
} from '@open-pencil/scene-graph/variables'

import { isPresentedFrame } from '#core/present/player'

/** A transition with its variables read where it starts. */
export interface FlowTransition extends ResolvedMotion {
  style: InteractionTransition['style']
}

/** One showing of a screen. Coming back to a screen shows the visit it was left from. */
export interface FlowVisit {
  /** The visit's own, so a screen shown twice is told apart. */
  key: number
  screenId: string
  /** How it replaced the screen before it, which Back plays in reverse. */
  transition: FlowTransition | null
}

/** A frame open over the screen. */
export interface FlowOverlay {
  key: number
  screenId: string
  /** Where the layer that opened it was on the screen, for one placed by hand. */
  from: Vector
  offset: Vector
  transition: FlowTransition | null
  /** The hover or press that keeps it open, which the screen under it goes on hearing; or null. */
  heldBy: string | null
}

/** A change under way: one screen giving way to another, or an overlay opening or closing. */
export interface FlowMove {
  key: number
  transition: FlowTransition
  /** Whether it plays backwards, as going back and closing do. */
  reversed: boolean
  /** The screen that leaves, when screens change. */
  leaving: FlowVisit | null
  /** The overlay that opens or closes, when one does. */
  overlay: FlowOverlay | null
}

export interface FlowState {
  /** The screens visited, the one on show last. */
  visits: readonly FlowVisit[]
  /** The overlays open, the top one last. */
  overlays: readonly FlowOverlay[]
  move: FlowMove | null
}

/** The screen a flow shows, which its history always ends with. */
export function currentVisit({ visits }: FlowState): FlowVisit {
  const visit = visits.at(-1)
  if (!visit) throw new Error('A flow always shows a screen')
  return visit
}

/** A flow that has just started on a screen. */
export const startedFlow = (screenId: string): FlowState => ({
  visits: [{ key: 0, screenId, transition: null }],
  overlays: [],
  move: null
})

/** A frame links go to: one at the top of a page, or in a section there. */
export function flowScreen(graph: SceneGraph, screenId: string | null): SceneNode | undefined {
  const node = screenId === null ? undefined : graph.getNode(screenId)
  return node && isScreen(graph, node) ? node : undefined
}

function isScreen(graph: SceneGraph, { parentId }: SceneNode): boolean {
  const parent = parentId ? graph.getNode(parentId) : undefined
  return parent?.type === 'CANVAS' || parent?.type === 'SECTION'
}

/** The layers at the top of a page, those in its sections and the sections in them included. */
function topLayers(graph: SceneGraph, parentId: string): SceneNode[] {
  return graph
    .getChildren(parentId)
    .flatMap((node) => (node.type === 'SECTION' ? topLayers(graph, node.id) : node))
}

/**
 * The screen a page's prototype starts on: the one the selection is in, else where the page's
 * first flow starts, else its first frame; null without any.
 */
export function flowStartId(
  graph: SceneGraph,
  pageId: string,
  selected: Iterable<string>
): string | null {
  for (const id of selected) {
    const screen = graph.closest(id, (node) => isScreen(graph, node) && isPresentedFrame(node))
    if (screen) return screen.id
  }
  const frames = topLayers(graph, pageId).filter(isPresentedFrame)
  const starts = frames.flatMap(({ id, flowStart }) =>
    flowStart ? { id, order: flowStart.order } : []
  )
  const first = starts.toSorted((a, b) => compareOrderKeys(a.order, b.order)).at(0)
  return (first ?? frames.toSorted((a, b) => a.y - b.y || a.x - b.x).at(0))?.id ?? null
}

/** How a frame opens over a screen. */
export const overlaySettings = (node: SceneNode | undefined): OverlaySettings =>
  node?.overlay ?? DEFAULT_OVERLAY

/** Where a link was followed from. */
export interface FlowOrigin {
  /** The layer that has the link, whose modes its transition's variables are read in. */
  layerId: string
  /** Where that layer is on the screen. */
  at: Vector
  /** The hover or press that follows it, for an overlay open only as long. */
  heldBy: string | null
}

export interface PlayFlowOptions {
  graph: () => SceneGraph
  read: () => FlowState
  write: (state: FlowState) => void
}

/** Moves a prototype between its screens and overlays. */
export class PlayFlow {
  private keys = 0

  constructor(private readonly options: PlayFlowOptions) {}

  /** Starts again on a screen, with nothing to go back to. */
  restart(screenId: string): void {
    this.keys = 0
    this.options.write(startedFlow(screenId))
  }

  /** Goes where a link leads; one whose screen is missing leads nowhere. */
  follow(link: LinkAction, origin: FlowOrigin): void {
    const graph = this.options.graph()
    const screen = flowScreen(graph, link.targetId)
    if (!screen) return
    const transition = link.transition && {
      style: link.transition.style,
      ...resolveMotion(graph, link.transition, origin.layerId)
    }
    if (link.navigation === 'NAVIGATE') this.navigate(screen.id, transition)
    else if (link.navigation === 'OVERLAY') this.open(screen.id, link, transition, origin)
    else if (link.navigation === 'SWAP') this.swap(screen.id, link, transition, origin)
  }

  /** Goes to the screen before, as it came. From an overlay, and on the first screen, it stays. */
  back(): void {
    const state = this.options.read()
    const before = state.visits.at(-2)
    if (!before || state.overlays.length > 0) return
    const leaving = currentVisit(state)
    this.options.write({
      visits: state.visits.slice(0, -1),
      overlays: [],
      move: this.move(leaving.transition, { leaving, overlay: null, reversed: true })
    })
  }

  /** Closes the top overlay, as it opened. */
  close(): void {
    const overlay = this.options.read().overlays.at(-1)
    if (overlay) this.remove(overlay)
  }

  /** Lets go of the overlays a hover or a press kept open. */
  letGo(heldBy: string): void {
    for (const overlay of this.options.read().overlays)
      if (overlay.heldBy === heldBy) this.remove(overlay)
  }

  /** A click outside the overlay that has the pointer, which closes it where its frame says so. */
  outside(): boolean {
    const overlay = this.options.read().overlays.findLast(({ heldBy }) => heldBy === null)
    if (!overlay) return false
    const settings = overlaySettings(this.options.graph().getNode(overlay.screenId))
    if (settings.closesOutside) this.remove(overlay)
    return settings.closesOutside
  }

  /** Ends a move that ran its course. */
  settle(key: number): void {
    const state = this.options.read()
    if (state.move?.key === key) this.options.write({ ...state, move: null })
  }

  private navigate(screenId: string, transition: FlowTransition | null): void {
    const state = this.options.read()
    const leaving = currentVisit(state)
    if (leaving.screenId === screenId) {
      if (state.overlays.length > 0) this.options.write({ ...state, overlays: [], move: null })
      return
    }
    this.options.write({
      visits: [...state.visits, { key: ++this.keys, screenId, transition }],
      overlays: [],
      move: this.move(transition, { leaving, overlay: null, reversed: false })
    })
  }

  private open(
    screenId: string,
    { overlayPosition }: LinkAction,
    transition: FlowTransition | null,
    { at, heldBy }: FlowOrigin
  ): void {
    const state = this.options.read()
    // A layer that still holds its overlay open opens no second one.
    if (heldBy !== null && state.overlays.some((overlay) => overlay.heldBy === heldBy)) return
    const offset = overlayPosition ?? { x: 0, y: 0 }
    const overlay = { key: ++this.keys, screenId, from: at, offset, transition, heldBy }
    this.options.write({
      ...state,
      overlays: [...state.overlays, overlay],
      move: this.move(transition, { leaving: null, overlay, reversed: false })
    })
  }

  /** Puts a frame in place of the top overlay. */
  private swap(
    screenId: string,
    link: LinkAction,
    transition: FlowTransition | null,
    origin: FlowOrigin
  ): void {
    const state = this.options.read()
    if (state.overlays.length === 0) return
    this.options.write({ ...state, overlays: state.overlays.slice(0, -1) })
    this.open(screenId, link, transition, { ...origin, heldBy: null })
  }

  private remove(overlay: FlowOverlay): void {
    const state = this.options.read()
    this.options.write({
      ...state,
      overlays: state.overlays.filter(({ key }) => key !== overlay.key),
      move: this.move(overlay.transition, { leaving: null, overlay, reversed: true })
    })
  }

  private move(
    transition: FlowTransition | null,
    change: Omit<FlowMove, 'key' | 'transition'>
  ): FlowMove | null {
    return transition && { key: ++this.keys, transition, ...change }
  }
}

/** How long a move plays, in seconds: a spring until it settles. */
export const flowMoveSeconds = ({ transition }: FlowMove) =>
  easingSeconds(transition.easing, transition.duration)

/**
 * How far along a move is `elapsed` seconds after it began: 0 at its start and 1 at its end, or
 * the other way round for one that plays backwards.
 */
export function flowMovePosition({ transition, reversed }: FlowMove, elapsed: number): number {
  const position = easingPosition(transition.easing, elapsed, transition.duration)
  return reversed ? 1 - position : position
}

/** How a screen or an overlay is drawn in a move: moved in pixels, faded, and darkened. */
export type FlowFrame = SlideFrame

const STILL: FlowFrame = { x: 0, y: 0, opacity: 1, dim: 0 }

/** The screens of a move where it is at `position`, and which of them is drawn on top. */
export interface ScreenFrames {
  leaving: FlowFrame
  current: FlowFrame
  above: 'leaving' | 'current'
}

/**
 * Where the two screens of a move are. They move as far as the larger of them, each from the top
 * left of the area they share.
 */
export function screenFrames(
  { transition, reversed }: FlowMove,
  position: number,
  leaving: Size,
  current: Size
): ScreenFrames {
  const width = Math.max(leaving.width, current.width)
  const height = Math.max(leaving.height, current.height)
  const style = transition.style === 'SCROLL_ANIMATE' ? 'NONE' : transition.style
  const frames = transitionFrames(style, position)
  const far = (frame: SlideFrame) => ({ ...frame, x: frame.x * width, y: frame.y * height })
  const [from, to] = [far(frames.from), far(frames.to)]
  const fromAbove = frames.above === 'from'
  return reversed
    ? { leaving: to, current: from, above: fromAbove ? 'current' : 'leaving' }
    : { leaving: from, current: to, above: fromAbove ? 'leaving' : 'current' }
}

const SIDES = {
  LEFT: [0, undefined],
  CENTER: [0.5, 0.5],
  RIGHT: [1, undefined],
  TOP: [undefined, 0],
  BOTTOM: [undefined, 1]
} as const

/** Where an overlay is on the screen: against the edges its frame names, or by hand. */
export function overlayPlace(
  { position }: OverlaySettings,
  { from, offset }: Pick<FlowOverlay, 'from' | 'offset'>,
  overlay: Size,
  viewport: Size
): Vector {
  if (position === 'MANUAL') return { x: from.x + offset.x, y: from.y + offset.y }
  const sides = position.split('_') as (keyof typeof SIDES)[]
  const across = sides.map((side) => SIDES[side][0]).findLast((at) => at !== undefined) ?? 0.5
  const down = sides.map((side) => SIDES[side][1]).find((at) => at !== undefined) ?? 0.5
  return {
    x: (viewport.width - overlay.width) * across,
    y: (viewport.height - overlay.height) * down
  }
}

/**
 * How an overlay that opens is drawn where its move is at `position`: it comes from beyond the
 * screen's edge, or fades in.
 */
export function overlayFrame(
  { style }: FlowTransition,
  position: number,
  place: Vector,
  overlay: Size,
  viewport: Size
): FlowFrame {
  const left = 1 - position
  if (style.endsWith('FROM_LEFT')) return { ...STILL, x: -(place.x + overlay.width) * left }
  if (style.endsWith('FROM_RIGHT')) return { ...STILL, x: (viewport.width - place.x) * left }
  if (style.endsWith('FROM_TOP')) return { ...STILL, y: -(place.y + overlay.height) * left }
  if (style.endsWith('FROM_BOTTOM')) return { ...STILL, y: (viewport.height - place.y) * left }
  return { ...STILL, opacity: Math.min(1, Math.max(0, position)) }
}
