import { partition } from 'es-toolkit/array'
import { isEqual } from 'es-toolkit/predicate'

import type { GUID } from '@open-pencil/kiwi/fig'
import type { VariableDataEntry } from '@open-pencil/kiwi/fig/codec'
import { guidToString, UNSET_GUID } from '@open-pencil/kiwi/fig/guid'
import type { SceneNode, VariableValue } from '@open-pencil/scene-graph'
import { instanceMainComponent, isInstanceLayerId } from '@open-pencil/scene-graph/instances'
import {
  isInteractionChange,
  mapInteractionReferences,
  type Interaction,
  type InteractionAction,
  type InteractionChange,
  type InteractionClaims,
  type InteractionTrigger,
  type LinkAction,
  type LinkResets
} from '@open-pencil/scene-graph/interactions'
import {
  formulaValueType,
  isEasing,
  variableValueReferences
} from '@open-pencil/scene-graph/variables'
import { isRecord } from '@open-pencil/std/records'

import {
  claimNewGuid,
  getOrCreateNodeGuid,
  parseGuidOrNull,
  type KiwiNodeChange,
  type SceneNodeToKiwiContext
} from '../export/context'
import { withFields } from '../fields'
import { easingActionFields, variableRecord } from '../slides/motion'
import { variableAlias } from '../variable/bindings'
import { variableValueToKiwi } from '../variable/value'
import {
  DRAG_TRIGGER,
  NAVIGATION_TYPES,
  readAction,
  readTrigger,
  RESET_FIELDS,
  savedInteractions,
  type SavedInteraction
} from './read'

type RawRecord = Record<string, unknown>

interface Writer {
  readonly context: SceneNodeToKiwiContext
  readonly localIdCounter: { value: number }
}

/** GUIDs of the interactions made in OpenPencil, whose ids spell none, for one export. */
const newInteractionGuids = new WeakMap<object, Map<string, GUID>>()

/**
 * An interaction's id as its record names it. A layer's record and the claims of the instances
 * showing it name it alike, so an id that spells no GUID gets the same one everywhere.
 */
function interactionGuid({ context, localIdCounter }: Writer, id: string): GUID {
  const own = parseGuidOrNull(id, { wholeParts: true })
  if (own) return own
  const key = context.assignedGuidValues ?? context
  const guids = newInteractionGuids.get(key) ?? new Map<string, GUID>()
  newInteractionGuids.set(key, guids)
  const guid = guids.get(id) ?? claimNewGuid(1, localIdCounter, context.assignedGuidValues)
  guids.set(id, guid)
  return guid
}

/** The record a link's layer is written as; a copy in an instance has none, nor a missing layer. */
function targetGuid({ context, localIdCounter }: Writer, id: string): GUID | undefined {
  return isInstanceLayerId(id) ? undefined : getOrCreateNodeGuid(context, id, localIdCounter)
}

/** An action or a trigger naming layers and variables by the GUIDs this export writes for them. */
function asWritten(writer: Writer, part: Pick<Interaction, 'trigger' | 'actions'>): Interaction {
  const [written] = mapInteractionReferences([{ id: '', ...part }], {
    target: (id) => {
      const guid = targetGuid(writer, id)
      return guid ? guidToString(guid) : id
    },
    variable: (id) => {
      const guid = writer.context.varIdToGuid?.get(id)
      return guid ? guidToString(guid) : id
    }
  })
  return written
}

/** The type of the data a value is written as, or undefined when a variable it reads is gone. */
function valueType({ context }: Writer, value: VariableValue): string | undefined {
  const { variables } = context.graph
  if (variableValueReferences(value).some((id) => !variables.has(id))) return undefined
  if (isEasing(value)) return 'EASING'
  if (typeof value !== 'object') return formulaValueType(value)
  if ('aliasId' in value) return variables.get(value.aliasId)?.type
  if (!('expression' in value)) return formulaValueType(value)
  return value.expression === 'FORMULA' ? value.type : 'COLOR'
}

function valueData(writer: Writer, value: VariableValue): VariableDataEntry | undefined {
  const type = valueType(writer, value)
  const { graph, varIdToGuid = new Map() } = writer.context
  return type === undefined ? undefined : variableValueToKiwi(graph, value, type, varIdToGuid)
}

function eventFields(writer: Writer, trigger: InteractionTrigger): RawRecord {
  switch (trigger.type) {
    case 'UNSUPPORTED':
      return trigger.record
    case 'ON_DRAG':
      return { interactionType: DRAG_TRIGGER }
    case 'MOUSE_ENTER':
    case 'MOUSE_LEAVE':
    case 'MOUSE_DOWN':
    case 'MOUSE_UP':
      return {
        interactionType: trigger.type,
        interactionMaintained: true,
        interactionDuration: trigger.delay
      }
    case 'AFTER_TIMEOUT':
      return {
        interactionType: trigger.type,
        transitionTimeout: trigger.timeout,
        transitionTimeoutVar: variableRecord(writer.context, trigger.timeoutVariableId)
      }
    case 'ON_KEY_DOWN':
      return {
        interactionType: trigger.type,
        keyTrigger: { keyCodes: [...trigger.keyCodes], triggerDevice: trigger.device }
      }
    case 'ON_MEDIA_HIT':
      return { interactionType: trigger.type, mediaHitTime: trigger.time }
    default:
      return { interactionType: trigger.type }
  }
}

function writeEvent(writer: Writer, trigger: InteractionTrigger, saved: unknown): RawRecord {
  const read = isRecord(saved) ? readTrigger(saved) : undefined
  if (isRecord(saved) && isEqual(read, asWritten(writer, { trigger, actions: [] }).trigger))
    return saved
  // Another trigger reads other fields, so only the same one keeps what its record held.
  const same = isRecord(saved) && read?.type === trigger.type ? saved : undefined
  return withFields(same, eventFields(writer, trigger))
}

function transitionFields({ context }: Writer, { transition }: LinkAction): RawRecord {
  if (!transition)
    return {
      transitionType: 'INSTANT_TRANSITION',
      transitionDuration: undefined,
      easingType: undefined,
      easingFunction: undefined,
      transitionDurationVar: undefined,
      easingVar: undefined
    }
  return {
    transitionType: transition.style,
    transitionDuration: transition.duration,
    easingFunction: undefined,
    ...easingActionFields(transition.easing),
    transitionDurationVar: variableRecord(context, transition.durationVariableId),
    easingVar: variableRecord(context, transition.easingVariableId),
    transitionShouldSmartAnimate: transition.matchLayers
  }
}

function resetFields(link: LinkResets): RawRecord {
  return Object.fromEntries(
    Object.entries(RESET_FIELDS).map(([name, field]) => [field, link[name as keyof LinkResets]])
  )
}

function linkFields(writer: Writer, action: LinkAction, saved: RawRecord | undefined): RawRecord {
  const before = saved && readAction(saved)
  // A link to a layer the document lacks goes on naming it only where its file did.
  const kept =
    before?.type === 'LINK' && before.targetId === action.targetId
      ? saved?.transitionNodeID
      : undefined
  return {
    connectionType: 'INTERNAL_NODE',
    navigationType: NAVIGATION_TYPES[action.navigation],
    transitionNodeID:
      action.targetId === null ? undefined : (targetGuid(writer, action.targetId) ?? kept),
    ...transitionFields(writer, action),
    overlayRelativePosition: action.overlayPosition && { ...action.overlayPosition },
    extraScrollOffset: action.scrollOffset && { ...action.scrollOffset },
    ...resetFields(action)
  }
}

/** The record of an action that changed, over what its saved record holds besides. */
function actionFields(
  writer: Writer,
  action: InteractionAction,
  saved: RawRecord | undefined
): RawRecord {
  const { context } = writer
  switch (action.type) {
    case 'UNSUPPORTED':
      return action.record
    case 'LINK':
      return linkFields(writer, action, saved)
    case 'URL':
      return {
        connectionType: 'URL',
        connectionURL: action.url,
        openUrlInNewTab: action.newTab
      }
    case 'SET_VARIABLE': {
      const known = action.variableId !== null && context.graph.variables.has(action.variableId)
      return {
        connectionType: 'SET_VARIABLE',
        targetVariable:
          known && action.variableId !== null
            ? { id: variableAlias(context.graph, action.variableId, context.varIdToGuid) }
            : undefined,
        targetVariableData: action.value === null ? undefined : valueData(writer, action.value)
      }
    }
    case 'CONDITIONAL': {
      const savedBlocks = Array.isArray(saved?.conditionalActions) ? saved.conditionalActions : []
      return {
        connectionType: 'CONDITIONAL',
        conditionalActions: action.blocks.flatMap((block, index) => {
          const condition = block.condition === null ? null : valueData(writer, block.condition)
          // Written without its condition, a block would always run.
          if (condition === undefined) return []
          const before: unknown = savedBlocks[index]
          const actions = isRecord(before) ? before.actions : undefined
          return [
            {
              ...(condition && { condition }),
              actions: writeActions(writer, block.actions, actions)
            }
          ]
        })
      }
    }
    default:
      return { connectionType: action.type }
  }
}

function writeActions(
  writer: Writer,
  actions: readonly InteractionAction[],
  saved: unknown
): RawRecord[] {
  return actions.map((action, index) => {
    const before: unknown = Array.isArray(saved) ? saved[index] : undefined
    const read = isRecord(before) ? readAction(before) : undefined
    const [written] = asWritten(writer, {
      trigger: { type: 'ON_CLICK' },
      actions: [action]
    }).actions
    if (isRecord(before) && isEqual(read, written)) return before
    const same = isRecord(before) && read?.type === action.type ? before : undefined
    return withFields(same, actionFields(writer, action, same))
  })
}

/** An interaction's record: what its saved one says still, and the rest over it. */
function writeInteraction(
  writer: Writer,
  { id, trigger, actions }: Interaction,
  saved: SavedInteraction | undefined
): RawRecord {
  const fields = {
    event: writeEvent(writer, trigger, saved?.record.event),
    actions: writeActions(writer, actions, saved?.record.actions)
  }
  // An instance's claims need an id to name the interaction by, which its record can lack.
  if (saved && !saved.removed)
    return { ...saved.record, id: saved.record.id ?? interactionGuid(writer, id), ...fields }
  return {
    id: interactionGuid(writer, id),
    ...fields,
    isDeleted: false,
    stateManagementVersion: 1
  }
}

function savedById(records: unknown): Map<string, SavedInteraction> {
  return new Map(savedInteractions(records).map((saved) => [saved.id, saved]))
}

/** Writes a layer's interactions, over the records `saved` holds for them. */
export function writeInteractions(
  context: SceneNodeToKiwiContext,
  interactions: readonly Interaction[],
  saved: unknown,
  localIdCounter: { value: number }
): RawRecord[] {
  const writer = { context, localIdCounter }
  const records = savedById(saved)
  const shown = new Set(interactions.map(({ id }) => id))
  // What the file marks as removed stays marked, unless the layer has it again.
  const removed = [...records.values()].filter(({ id, removed }) => removed && !shown.has(id))
  return [
    ...interactions.map((interaction) =>
      writeInteraction(writer, interaction, records.get(interaction.id))
    ),
    ...removed.map(({ record }) => record)
  ]
}

/**
 * The layer a changed link goes to. One the document lacks keeps the GUID its file named it by,
 * unless this write gave that to something else.
 */
function changedTarget(writer: Writer, id: string | null): GUID {
  const guid = id === null ? undefined : targetGuid(writer, id)
  if (guid) return guid
  const missing =
    id === null || writer.context.assignedGuidValues?.has(id) ? null : parseGuidOrNull(id)
  return missing ?? { ...UNSET_GUID }
}

/** A change to the component's links, with no trigger, as Figma writes one. */
function writeInteractionChange(writer: Writer, { id, links }: InteractionChange): RawRecord {
  return {
    id: interactionGuid(writer, id),
    event: {},
    actions: links.map((link) =>
      withFields(undefined, {
        // A link the instance lets go of says so, where one it leaves alone says nothing.
        transitionNodeID:
          link.targetId === undefined ? undefined : changedTarget(writer, link.targetId),
        ...resetFields(link)
      })
    ),
    isDeleted: false,
    stateManagementVersion: 1
  }
}

/** Writes an instance's claims on a layer's interactions: its own first, then the removed ones. */
export function writeInteractionClaims(
  context: SceneNodeToKiwiContext,
  claims: InteractionClaims,
  localIdCounter: { value: number }
): RawRecord[] {
  const writer = { context, localIdCounter }
  const [removed, own] = partition([...claims], ([, claim]) => claim === null)
  return [
    ...own.flatMap(([, claim]): RawRecord[] => {
      if (claim === null) return []
      return isInteractionChange(claim)
        ? [writeInteractionChange(writer, claim)]
        : [writeInteraction(writer, claim, undefined)]
    }),
    ...removed.map(([id]) => ({ id: interactionGuid(writer, id), isDeleted: true }))
  ]
}

/** Writes what a layer does in a prototype. A slide's move to the next is written apart. */
export function serializeInteractions(
  context: SceneNodeToKiwiContext,
  node: SceneNode,
  nc: KiwiNodeChange,
  localIdCounter: { value: number }
): void {
  const saved = node.source.fig.rawNodeFields.prototypeInteractions
  const interactions = writeInteractions(context, node.interactions, saved, localIdCounter)
  // An instance without the interactions its component has says so.
  const cleared =
    node.type === 'INSTANCE' &&
    (instanceMainComponent(context.graph, node)?.interactions.length ?? 0) > 0
  if (interactions.length > 0 || Array.isArray(saved) || cleared)
    nc.prototypeInteractions = interactions
}
