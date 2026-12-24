import type {
  ComponentPropertyType,
  SceneGraph,
  SceneNode,
  SlotSettings
} from '@open-pencil/scene-graph'
import {
  createComponentPropertyId,
  componentPropertyDefinitions
} from '@open-pencil/scene-graph/components'
import { putsMainInInstance, turnComponentsIntoFrames } from '@open-pencil/scene-graph/instances'
import {
  DEFAULT_SLOT_SETTINGS,
  createSlotProperty,
  resetSlotContent,
  slotLimitViolations,
  slotPropertyId,
  slotScope,
  type SlotLimitViolation
} from '@open-pencil/scene-graph/slots'

import { acceptingParent } from '#core/editor/components/slots'
import { claimSlot } from '#core/figma-api/claims'
import { graphOf } from '#core/figma-api/graph'

import { assertProxyEditable, nodeId, raw } from './accessors/utils'
import type { NodeProxyInternals, ProxyThis } from './accessors/utils'
import type { NodeProxyHost } from './proxy'

/** Figma's slot limits, where an unset count reads as null. */
export interface FigmaSlotSettings {
  stretchChildOnInsert?: boolean
  displayEmptyByDefault?: boolean
  minChildren?: number | null
  maxChildren?: number | null
  allowPreferredValuesOnly?: boolean
}

/** A count after a Figma change: null clears it, undefined keeps the current one. */
function count(change: number | null | undefined, current: number | undefined) {
  return change === null ? undefined : (change ?? current)
}

/** Apply Figma slot settings to a definition's own. */
export function mergeSlotSettings(
  current: SlotSettings | undefined,
  changes: FigmaSlotSettings
): SlotSettings {
  const base = { ...DEFAULT_SLOT_SETTINGS, ...current }
  const next: SlotSettings = {
    stretchChildOnInsert: changes.stretchChildOnInsert ?? base.stretchChildOnInsert,
    displayEmptyByDefault: changes.displayEmptyByDefault ?? base.displayEmptyByDefault,
    allowPreferredValuesOnly: changes.allowPreferredValuesOnly ?? base.allowPreferredValuesOnly
  }
  const minChildren = count(changes.minChildren, base.minChildren)
  const maxChildren = count(changes.maxChildren, base.maxChildren)
  if (minChildren !== undefined) next.minChildren = minChildren
  if (maxChildren !== undefined) next.maxChildren = maxChildren
  return next
}

export function figmaSlotSettings(settings: SlotSettings): FigmaSlotSettings {
  return {
    ...settings,
    minChildren: settings.minChildren ?? null,
    maxChildren: settings.maxChildren ?? null
  }
}

export function assertSlotSettings(
  type: ComponentPropertyType,
  settings: FigmaSlotSettings | undefined
): void {
  if (settings && type !== 'SLOT')
    throw new Error("slotSettings is only supported for 'SLOT' properties")
}

/**
 * Ready a move of `childId` into `parentId` the way Figma's appendChild does: the locked part
 * of an instance refuses it, and a slot on either side becomes the instance's own content.
 */
export function prepareSlotMove(
  owner: object,
  parentId: string,
  childId: string,
  method: 'appendChild' | 'insertChild'
): void {
  const g = graphOf(owner)
  const sourceParentId = g.getNode(childId)?.parentId
  const source = sourceParentId ? slotScope(g, sourceParentId) : undefined
  assertMainsStayOutOfInstances(g, parentId, [{ id: childId }], method)
  prepareSlotInsertion(owner, parentId, method)
  if (source?.kind === 'slot') claimSlot(owner, source)
}

/**
 * Ready adding new layers under `parentId`, as a tool that builds layers in place does, by the
 * rule appendChild follows: the locked part of an instance refuses them, since its layers come
 * from the component, and a slot's content becomes the instance's own first. `owner` is the API,
 * or a node of it, that the edit goes through.
 */
export function prepareSlotInsertion(owner: object, parentId: string, method: string): void {
  const g = graphOf(owner)
  const refusal = slotInsertionRefusal(g, parentId, method)
  if (refusal) throw new Error(refusal)
  const target = slotScope(g, parentId)
  if (target.kind === 'slot') claimSlot(owner, target)
}

/**
 * Why `prepareSlotInsertion` would refuse new layers under `parentId`, or `null`, changing
 * nothing: for a tool that checks before work it cannot take back, such as a paid generation.
 */
export function slotInsertionRefusal(
  g: SceneGraph,
  parentId: string,
  method: string
): string | null {
  return slotScope(g, parentId).kind === 'locked' ? parentInInstanceRefusal(method) : null
}

/** Figma's message for a move into an instance. */
export function parentInInstanceRefusal(method: string): string {
  return `in ${method}: Cannot move node. New parent is an instance or is inside of an instance`
}

/** Refuses a main component, or a layer holding one, moved under an instance, its slots included. */
export function assertMainsStayOutOfInstances(
  g: SceneGraph,
  parentId: string,
  moved: readonly Pick<SceneNode, 'id'>[],
  method: string
): void {
  if (moved.some(({ id }) => putsMainInInstance(g, id, parentId))) {
    throw new Error(parentInInstanceRefusal(method))
  }
}

/**
 * Clones a layer beside itself, or beside the instance whose locked part it is in, as a paste
 * there lands. In a slot the clone is the instance's own content, so a main component in it
 * becomes a frame.
 */
export function cloneBeside(owner: object, node: SceneNode, parentId: string): SceneNode | null {
  const g = graphOf(owner)
  const targetId = acceptingParent({ graph: g }, parentId)
  const scope = slotScope(g, targetId)
  if (scope.kind === 'slot') claimSlot(owner, scope)
  const clone = g.cloneTree(node.id, node.parentId ?? parentId)
  if (!clone) {
    return null
  }
  if (targetId !== parentId) {
    g.reparentNode(clone.id, targetId)
  }
  if (scope.kind === 'slot') {
    turnComponentsIntoFrames(g, clone.id)
  }
  return clone
}

/**
 * Ready removing a layer the way Figma's remove() does: the locked part of an instance,
 * slot frames included, refuses it, and slot content becomes the instance's own first.
 */
export function prepareSlotRemoval(owner: object, nodeId: string): void {
  const g = graphOf(owner)
  const parentId = g.getNode(nodeId)?.parentId
  if (!parentId) return
  const scope = slotScope(g, parentId)
  if (scope.kind === 'locked') throw new Error('in remove: Removing this node is not allowed')
  if (scope.kind === 'slot') claimSlot(owner, scope)
}

function host(target: ProxyThis, internals: NodeProxyInternals): NodeProxyHost {
  return target[internals.api] as NodeProxyHost
}

/** The instance slot a proxy is, if it is the frame of one. */
function instanceSlot(target: ProxyThis, internals: NodeProxyInternals) {
  const scope = slotScope(graphOf(target), nodeId(target, internals))
  return scope.kind === 'slot' && scope.frame.id === nodeId(target, internals) ? scope : undefined
}

/** `ComponentNode.createSlot` and the `SlotNode` members Figma's plugin API defines. */
export function installSlotAccessors(prototype: object, internals: NodeProxyInternals): void {
  Object.defineProperties(prototype, {
    createSlot: {
      // Figma appends a 100×100 frame named Slot, Slot 2, … and a SLOT property of that name.
      value(this: ProxyThis) {
        const component = raw(this, internals)
        if (component.type !== 'COMPONENT')
          throw new Error('createSlot() can only be called on components')
        assertProxyEditable(this, internals)
        const g = graphOf(this)
        const frame = g.createNode('FRAME', component.id, { name: 'Slot' })
        const definition = createSlotProperty(g, frame.id, createComponentPropertyId())
        if (!definition) throw new Error('Failed to create slot')
        g.updateNode(frame.id, { name: definition.name })
        return host(this, internals).wrapNode(frame.id)
      }
    },
    resetSlot: {
      value(this: ProxyThis) {
        if (!slotPropertyId(raw(this, internals)))
          throw new Error('resetSlot() can only be called on slots')
        assertProxyEditable(this, internals)
        const scope = instanceSlot(this, internals)
        if (scope) resetSlotContent(graphOf(this), scope)
      }
    },
    limitViolations: {
      // Figma measures limits only where an instance shows the slot; a main component's slot
      // reports none.
      get(this: ProxyThis): SlotLimitViolation[] {
        const scope = instanceSlot(this, internals)
        if (!scope) return []
        const g = graphOf(this)
        const definition = componentPropertyDefinitions(g, scope.instance).find(
          (item) => item.id === scope.propertyId
        )
        if (!definition) return []
        return slotLimitViolations(g, definition, g.getChildren(scope.frame.id))
      }
    }
  })
}
