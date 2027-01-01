// What a live island's layers do when the pointer or time reaches them, by the rules of Figma's
// player (desktop 126): "Change to" brings an instance to another variant, and every other action
// is followed by the prototype around the island.
import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { findLayerByPath, isWithinLayer, layerPath } from '@open-pencil/scene-graph/behaviours'
import type {
  Interaction,
  InteractionAction,
  InteractionTrigger,
  LinkAction
} from '@open-pencil/scene-graph/interactions'
import { resolveTiming } from '@open-pencil/scene-graph/variables'
import { appendAll } from '@open-pencil/std/arrays'

import {
  changedInstance,
  DESIGNED,
  DESIGNED_VARIANTS,
  isChange,
  shownId,
  type InstanceVariants,
  type PlayVariants,
  type VariantChange
} from './variants'

/** An action that leaves the island: to another screen, back, out of an overlay, or to a page. */
export type FollowedAction =
  | LinkAction
  | Extract<InteractionAction, { type: 'BACK' | 'CLOSE' | 'URL' }>

/** Whether an action leads somewhere in `graph`: a link needs the layer it goes to. */
function isFollowed(graph: SceneGraph, action: InteractionAction): action is FollowedAction {
  if (action.type === 'LINK')
    return (
      action.navigation !== 'CHANGE_TO' &&
      action.targetId !== null &&
      graph.getNode(action.targetId) !== undefined
    )
  return action.type === 'BACK' || action.type === 'CLOSE' || action.type === 'URL'
}

/** Whether a layer leads somewhere else, in the document that holds the layers it goes to. */
export const leadsElsewhere = (graph: SceneGraph, node: SceneNode): boolean =>
  node.interactions.some(({ actions }) => actions.some((action) => isFollowed(graph, action)))

/** Follows what an island's layers lead to; an island on its own has nothing to follow them. */
export interface PlayLinks {
  /** The document, which holds the screens links go to. */
  graph: () => SceneGraph
  /** `heldBy` names the hover or press an overlay stays open for, or is null. */
  follow: (action: FollowedAction, path: string, heldBy: string | null) => void
  letGo: (heldBy: string) => void
}

/** A change that waits for its time: a variant shown for a while, or a delayed pointer trigger. */
export interface PendingChange {
  /** The same while the variant that asks for the change stays shown. */
  key: string
  /** Seconds to wait. */
  delay: number
  layer: string
  interactionId: string
}

/** `node` and the layers inside it that are drawn. */
function shownLayers(graph: SceneGraph, node: SceneNode): SceneNode[] {
  if (!node.visible) return []
  return [node, ...graph.getChildren(node.id).flatMap((child) => shownLayers(graph, child))]
}

const goesToScreen = (action: FollowedAction) =>
  action.type === 'BACK' || (action.type === 'LINK' && action.navigation === 'NAVIGATE')

const heldName = (slot: 'hovered' | 'pressed', path: string) => `${slot}\n${path}`

export interface PlayInteractionsOptions {
  rootId: () => string
  /** The island's layers as they are shown now, read again after every change. */
  shown: () => SceneGraph
  read: () => PlayVariants
  write: (variants: PlayVariants) => void
  /** Whether the instance at a path runs as a behaviour's control, whose variant is its own. */
  controlled: (path: string) => boolean
  links?: PlayLinks
}

/** Plays an island's interactions: a pointer over its layers, by path, and time. */
export class PlayInteractions {
  /** The layers under the pointer, outermost first. */
  private over: readonly string[] = []
  /** The layers whose hover or press keeps an overlay open. */
  private readonly holding = { hovered: new Set<string>(), pressed: new Set<string>() }

  /**
   * The layers whose hover or press holds a variant. Screens share what was changed, and each lets
   * go only of its own.
   */
  private readonly held = { hovered: new Set<string>(), pressed: new Set<string>() }

  /** The timed links followed since the screen was shown, each of which is followed once. */
  private readonly done = new Set<string>()

  constructor(private readonly options: PlayInteractionsOptions) {}

  /** Starts again as designed, with nothing under the pointer until it moves. */
  reset(): void {
    this.leave()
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

  /**
   * The innermost layer that takes clicks takes it, and those around it do not. False when none
   * of them does.
   */
  click(paths: readonly string[]): boolean {
    const path = this.innermost(paths, (trigger) => trigger.type === 'ON_CLICK')
    if (path === undefined) return false
    for (const interaction of this.interactions(path))
      if (interaction.trigger.type === 'ON_CLICK') this.run(path, interaction)
    return true
  }

  private shownNow() {
    const rootId = this.options.rootId()
    const graph = this.options.shown()
    const root = graph.getNode(rootId)
    return { graph, rootId, layers: root ? shownLayers(graph, root) : [] }
  }

  /** The layers that take a click or a press now, by path, as a click beside them points out. */
  hotspots(): string[] {
    const { graph, rootId, layers } = this.shownNow()
    return layers.flatMap((node) =>
      node.interactions.some(
        ({ trigger }) => trigger.type === 'ON_CLICK' || trigger.type === 'ON_PRESS'
      )
        ? [layerPath(graph, rootId, node.id)]
        : []
    )
  }

  /** The pointer and every press let go, as when the island leaves the screen. */
  leave(): void {
    this.over = []
    this.letGo('hovered', () => true)
    this.letGo('pressed', () => true)
    this.done.clear()
  }

  /** The changes the variants shown now make by themselves after a while. */
  timed(): PendingChange[] {
    const { graph, rootId, layers } = this.shownNow()
    return layers.flatMap((node) =>
      node.interactions.flatMap((interaction) => {
        const { trigger } = interaction
        if (trigger.type !== 'AFTER_TIMEOUT') return []
        const { timeoutVariableId, timeout } = trigger
        const delay = resolveTiming(graph, timeoutVariableId, node.id, timeout)
        return this.pending(layerPath(graph, rootId, node.id), interaction, delay).filter(
          ({ key }) => !this.done.has(key)
        )
      })
    )
  }

  /**
   * Runs the changes whose time came, except where the variant that asked for one is shown no
   * more. All are read before any is made, so the island's layers are resolved once for them.
   */
  due(changes: readonly PendingChange[]): void {
    const runs = changes.flatMap((change) => {
      const interaction = this.waiting(change)
      if (!interaction) return []
      const { key, layer } = change
      // One that changes a variant waits again whenever that variant is shown.
      if (this.changesOf(layer, interaction).length === 0) this.done.add(key)
      return [{ layer, interaction }]
    })
    this.make(runs)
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
    this.make([{ layer: path, interaction }])
  }

  /** Follows first, as a variant changed to may not draw the layer that leads somewhere. */
  private make(runs: readonly { layer: string; interaction: Interaction }[]): void {
    const changes = runs.flatMap(({ layer, interaction }) => this.changesOf(layer, interaction))
    for (const { layer, interaction } of runs) this.follow(layer, interaction)
    this.rest(changes)
  }

  /** What an interaction leads to, in order; of several screens it goes to, the last. */
  private followed({ actions }: Interaction): FollowedAction[] {
    const { links } = this.options
    if (!links) return []
    const followed = actions.filter((action) => isFollowed(links.graph(), action))
    const last = followed.findLast(goesToScreen)
    return followed.filter((action) => !goesToScreen(action) || action === last)
  }

  private follow(path: string, interaction: Interaction): void {
    for (const action of this.followed(interaction)) this.options.links?.follow(action, path, null)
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
      if (runs.some(({ changed }) => isWithinLayer(layer, changed)))
        this.hold('hovered', 'ON_HOVER', layer)
  }

  private interactions(path: string): Interaction[] {
    return findLayerByPath(this.options.shown(), this.options.rootId(), path)?.interactions ?? []
  }

  /** Whether the layer at `path` and all that holds it are visible. */
  private drawn(path: string): boolean {
    const graph = this.options.shown()
    const layer = findLayerByPath(graph, this.options.rootId(), path)
    return !!layer && !graph.closest(layer.id, (node) => !node.visible)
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
      for (const action of this.followed(interaction))
        if (action.type === 'LINK' && action.navigation === 'OVERLAY') {
          this.holding[slot].add(path)
          this.options.links?.follow(action, path, heldName(slot, path))
        }
      for (const action of interaction.actions.filter(isChange)) {
        const changed = this.target(path, action)
        if (changed === undefined || action.targetId === null) continue
        const { transition, targetId: componentId } = action
        this.held[slot].add(path)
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
    for (const layer of this.holding[slot]) {
      if (!ends(layer)) continue
      this.holding[slot].delete(layer)
      this.options.links?.letGo(heldName(slot, layer))
    }
    for (const [path, variants] of this.options.read().instances) {
      const held = variants[slot]
      if (held && this.held[slot].has(held.layer) && ends(held.layer))
        this.set(path, { ...variants, [slot]: null }, held.transition)
    }
    for (const layer of this.held[slot]) if (ends(layer)) this.held[slot].delete(layer)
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
        ? [...changes.filter((change) => !isWithinLayer(change.path, path)), { path, transition }]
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
    if (changed === undefined && this.followed(interaction).length === 0) return []
    const shown = (changed !== undefined && shownId(this.variants(changed))) || ''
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
