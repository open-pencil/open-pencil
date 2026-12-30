// What "Change to" interactions do to a live island's instances, by the rules of Figma's player
// (desktop 126): an instance rests on one variant, "while hovering" and "while pressing" show
// another over it for as long as they last, and only the variant shown says what happens next.
import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { findLayerByPath, layerPath } from '@open-pencil/scene-graph/behaviours'
import { instanceMainComponent } from '@open-pencil/scene-graph/instances'
import type {
  Interaction,
  InteractionTransition,
  InteractionTrigger,
  LinkAction
} from '@open-pencil/scene-graph/interactions'
import { resolveMotion, resolveTiming } from '@open-pencil/scene-graph/variables'
import { appendAll } from '@open-pencil/std/arrays'

import type { InstanceState } from './states'

/** A variant shown over the one an instance rests on, until the pointer lets go of `layer`. */
interface HeldVariant {
  componentId: string
  /** The layer whose interaction holds it, by path. */
  layer: string
  transition: InteractionTransition | null
}

/** The variants one instance of an island shows; one nothing changed has none. */
interface InstanceVariants {
  /** The variant it rests on, or null for the one the document gives it. */
  rest: string | null
  hovered: HeldVariant | null
  pressed: HeldVariant | null
}

/** How the last change of an instance's variant plays: its path, and its transition if any. */
export interface VariantChange {
  path: string
  transition: InteractionTransition | null
}

/** What an island's interactions changed so far. Each change makes a new one. */
export interface PlayVariants {
  instances: ReadonlyMap<string, InstanceVariants>
  /** The last change of each instance; a change drops those of the instances inside it. */
  changes: readonly VariantChange[]
}

export const DESIGNED_VARIANTS: PlayVariants = { instances: new Map(), changes: [] }

/** A change that waits for its time: a variant shown for a while, or a delayed pointer trigger. */
export interface PendingChange {
  /** The same while the variant that asks for the change stays shown. */
  key: string
  /** Seconds to wait. */
  delay: number
  layer: string
  interactionId: string
}

/** Whether the layer at `path` is the one at `outer` or inside it. */
const isInside = (path: string, outer: string) =>
  outer === '' || path === outer || path.startsWith(`${outer}/`)

const DESIGNED: InstanceVariants = { rest: null, hovered: null, pressed: null }

const shownId = ({ rest, hovered, pressed }: InstanceVariants) =>
  pressed?.componentId ?? hovered?.componentId ?? rest

/** How each changed instance is shown, by path, for `resolvePlayState`. */
export function variantStates({ instances }: PlayVariants): Map<string, InstanceState> {
  const states = new Map<string, InstanceState>()
  for (const [path, variants] of instances) {
    const componentId = shownId(variants)
    if (componentId !== null) states.set(path, { componentId })
  }
  return states
}

const isChange = (action: Interaction['actions'][number]): action is LinkAction =>
  action.type === 'LINK' && action.navigation === 'CHANGE_TO' && action.targetId !== null

/** The instance a layer's "Change to" changes: the nearest one showing a variant of that set. */
function changedInstance(
  graph: SceneGraph,
  layer: SceneNode,
  targetId: string
): SceneNode | undefined {
  const set = graph.getNode(targetId)?.parentId
  if (!set || graph.getNode(set)?.type !== 'COMPONENT_SET') return undefined
  return graph.closest(
    layer.id,
    (node) => node.type === 'INSTANCE' && instanceMainComponent(graph, node)?.parentId === set
  )
}

/** Whether a layer has an interaction that changes an instance to another variant. */
export function changesVariant(graph: SceneGraph, node: SceneNode): boolean {
  return node.interactions.some(({ actions }) =>
    actions.some(
      (action) =>
        isChange(action) &&
        action.targetId !== null &&
        changedInstance(graph, node, action.targetId) !== undefined
    )
  )
}

/** `node` and the layers inside it that are drawn. */
function shownLayers(graph: SceneGraph, node: SceneNode): SceneNode[] {
  if (!node.visible) return []
  return [node, ...graph.getChildren(node.id).flatMap((child) => shownLayers(graph, child))]
}

export interface PlayInteractionsOptions {
  rootId: () => string
  /** The island's layers as they are shown now, read again after every change. */
  shown: () => SceneGraph
  read: () => PlayVariants
  write: (variants: PlayVariants) => void
  /** Whether the instance at a path runs as a behaviour's control, whose variant is its own. */
  controlled: (path: string) => boolean
}

/** Plays an island's "Change to" interactions: a pointer over its layers, by path, and time. */
export class PlayInteractions {
  /** The layers under the pointer, outermost first. */
  private over: readonly string[] = []

  constructor(private readonly options: PlayInteractionsOptions) {}

  /** Starts again as designed, with nothing under the pointer until it moves. */
  reset(): void {
    this.over = []
    this.options.write(DESIGNED_VARIANTS)
  }

  /** The pointer is over these layers now, outermost first, or over none. */
  hover(paths: readonly string[]): PendingChange[] {
    const left = this.over.filter((path) => !paths.includes(path))
    const entered = paths.filter((path) => !this.over.includes(path))
    this.over = paths
    // Innermost first: a layer's own leave comes before that of what holds it.
    const pending = left.toReversed().flatMap((path) => this.point('MOUSE_LEAVE', path))
    this.letGo('hovered', (layer) => !paths.includes(layer))
    for (const path of entered) this.hold('hovered', 'ON_HOVER', path)
    return [...pending, ...entered.flatMap((path) => this.point('MOUSE_ENTER', path))]
  }

  press(paths: readonly string[]): PendingChange[] {
    const pressed = this.innermost(paths, (trigger) => trigger.type === 'ON_PRESS')
    if (pressed !== undefined) this.hold('pressed', 'ON_PRESS', pressed)
    return paths.toReversed().flatMap((path) => this.point('MOUSE_DOWN', path))
  }

  /** The pointer is let go, over `paths`; a press lasts until then wherever the pointer went. */
  release(paths: readonly string[]): PendingChange[] {
    this.letGo('pressed', () => true)
    return paths.toReversed().flatMap((path) => this.point('MOUSE_UP', path))
  }

  /** The innermost layer that takes clicks takes it, and those around it do not. */
  click(paths: readonly string[]): void {
    const path = this.innermost(paths, (trigger) => trigger.type === 'ON_CLICK')
    if (path === undefined) return
    for (const interaction of this.interactions(path))
      if (interaction.trigger.type === 'ON_CLICK') this.run(path, interaction)
  }

  /** The changes the variants shown now make by themselves after a while. */
  timed(): PendingChange[] {
    const rootId = this.options.rootId()
    const graph = this.options.shown()
    const root = graph.getNode(rootId)
    return (root ? shownLayers(graph, root) : []).flatMap((node) =>
      node.interactions.flatMap((interaction) => {
        const { trigger } = interaction
        if (trigger.type !== 'AFTER_TIMEOUT') return []
        const { timeoutVariableId, timeout } = trigger
        const delay = resolveTiming(graph, timeoutVariableId, node.id, timeout)
        return this.pending(layerPath(graph, rootId, node.id), interaction, delay)
      })
    )
  }

  /**
   * Runs the changes whose time came, except where the variant that asked for one is shown no
   * more. All are read before any is made, so the island's layers are resolved once for them.
   */
  due(changes: readonly PendingChange[]): void {
    this.rest(
      changes.flatMap((change) => {
        const interaction = this.waiting(change)
        return interaction ? this.changesOf(change.layer, interaction) : []
      })
    )
  }

  /**
   * Whether the variant that asked for a change is still shown, and its layer drawn if time alone
   * makes the change; its wait is over once it is not.
   */
  stillWaits(change: PendingChange): boolean {
    return this.waiting(change) !== undefined
  }

  private waiting({ key, delay, layer, interactionId }: PendingChange): Interaction | undefined {
    const interaction = this.interactions(layer).find(({ id }) => id === interactionId)
    if (interaction?.trigger.type === 'AFTER_TIMEOUT' && !this.drawn(layer)) return undefined
    const asked = interaction && this.pending(layer, interaction, delay)
    return asked?.some((now) => now.key === key) ? interaction : undefined
  }

  private run(path: string, interaction: Interaction): void {
    this.rest(this.changesOf(path, interaction))
  }

  /** The instances an interaction of the layer at `path` changes, and what to. */
  private changesOf(path: string, { actions }: Interaction) {
    return actions.filter(isChange).flatMap((action) => {
      const changed = this.target(path, action)
      return changed === undefined ? [] : [{ changed, action }]
    })
  }

  /** Has instances rest on other variants. */
  private rest(runs: readonly { changed: string; action: LinkAction }[]): void {
    for (const { changed, action } of runs)
      this.set(changed, { rest: action.targetId, hovered: null, pressed: null }, action.transition)
    // The pointer is still over what it was over, so a new variant shows its hover at once.
    for (const layer of this.over)
      if (runs.some(({ changed }) => isInside(layer, changed)))
        this.hold('hovered', 'ON_HOVER', layer)
  }

  private interactions(path: string): Interaction[] {
    return findLayerByPath(this.options.shown(), this.options.rootId(), path)?.interactions ?? []
  }

  /** Whether the layer at `path` and all that holds it in the island are visible. */
  private drawn(path: string): boolean {
    const graph = this.options.shown()
    const rootId = this.options.rootId()
    let layer = findLayerByPath(graph, rootId, path)
    while (layer?.visible) {
      if (layer.id === rootId) return true
      layer = layer.parentId ? graph.getNode(layer.parentId) : undefined
    }
    return false
  }

  private innermost(
    paths: readonly string[],
    takes: (trigger: InteractionTrigger) => boolean
  ): string | undefined {
    return paths.findLast((path) => this.interactions(path).some(({ trigger }) => takes(trigger)))
  }

  /** The path of the instance an action of the layer at `path` changes, if it may. */
  private target(path: string, { targetId }: LinkAction): string | undefined {
    const rootId = this.options.rootId()
    const graph = this.options.shown()
    const layer = findLayerByPath(graph, rootId, path)
    const instance = layer && targetId !== null && changedInstance(graph, layer, targetId)
    if (!instance) return undefined
    const changed = layerPath(graph, rootId, instance.id)
    return this.options.controlled(changed) ? undefined : changed
  }

  /** Shows what the layer at `path` changes to while `trigger` lasts. */
  private hold(slot: 'hovered' | 'pressed', trigger: 'ON_HOVER' | 'ON_PRESS', path: string): void {
    for (const interaction of this.interactions(path)) {
      if (interaction.trigger.type !== trigger) continue
      for (const action of interaction.actions.filter(isChange)) {
        const changed = this.target(path, action)
        if (changed === undefined || action.targetId === null) continue
        const { transition, targetId: componentId } = action
        this.set(
          changed,
          { ...this.variants(changed), [slot]: { componentId, layer: path, transition } },
          transition
        )
      }
    }
  }

  /** Lets go of what is held by the layers `ends` picks, which plays the same change back. */
  private letGo(slot: 'hovered' | 'pressed', ends: (layer: string) => boolean): void {
    for (const [path, variants] of this.options.read().instances) {
      const held = variants[slot]
      if (held && ends(held.layer)) this.set(path, { ...variants, [slot]: null }, held.transition)
    }
  }

  private variants(path: string): InstanceVariants {
    return this.options.read().instances.get(path) ?? DESIGNED
  }

  private set(path: string, next: InstanceVariants, transition: VariantChange['transition']) {
    const { read, write } = this.options
    const { instances, changes } = read()
    const before = this.variants(path)
    // A variant held under another, as a hover under a press, changes nothing seen.
    const seen = shownId(before) !== shownId(next)
    write({
      instances: new Map(instances).set(path, next),
      changes: seen
        ? [...changes.filter((change) => !isInside(change.path, path)), { path, transition }]
        : changes
    })
  }

  /** Runs the interactions a pointer trigger starts on a layer, and gives those that wait. */
  private point(
    type: 'MOUSE_ENTER' | 'MOUSE_LEAVE' | 'MOUSE_DOWN' | 'MOUSE_UP',
    path: string
  ): PendingChange[] {
    const pending: PendingChange[] = []
    for (const interaction of this.interactions(path)) {
      const { trigger } = interaction
      if (trigger.type !== type) continue
      if (trigger.delay > 0) appendAll(pending, this.pending(path, interaction, trigger.delay))
      else this.run(path, interaction)
    }
    return pending
  }

  private pending(layer: string, interaction: Interaction, delay: number): PendingChange[] {
    // One whose variant is missing changes nothing, and the next still does.
    const changed = this.changesOf(layer, interaction).at(0)?.changed
    if (changed === undefined) return []
    const shown = shownId(this.variants(changed)) ?? ''
    return [
      {
        key: [layer, interaction.id, shown].join('\n'),
        delay,
        layer,
        interactionId: interaction.id
      }
    ]
  }
}

/** The transition each changed instance plays, by path, in the modes it is in; null for none. */
export function variantTransitions(graph: SceneGraph, rootId: string, { changes }: PlayVariants) {
  return new Map(
    changes.map(({ path, transition }) => {
      const instance = findLayerByPath(graph, rootId, path)
      // Only a smart animate moves layers from one variant to the other.
      const plays = instance && transition?.style === 'SMART_ANIMATE'
      return [path, plays ? resolveMotion(graph, transition, instance.id) : null] as const
    })
  )
}
