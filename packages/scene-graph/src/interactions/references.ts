import { compact } from 'es-toolkit/array'

import type { VariableValue } from '../types'
import { mapMotionVariables, motionVariableIds } from '../variables/motion'
import { mapVariableValueReferences, variableValueReferences } from '../variables/value'
import type { Interaction, InteractionAction, InteractionTrigger } from './types'

/** Every action of `actions`, those inside conditions included. */
function* flatActions(actions: readonly InteractionAction[]): Generator<InteractionAction> {
  for (const action of actions) {
    yield action
    if (action.type === 'CONDITIONAL')
      for (const block of action.blocks) yield* flatActions(block.actions)
  }
}

/** The layers `interactions` go to. */
export function interactionTargetIds(interactions: readonly Interaction[]): string[] {
  return interactions.flatMap(({ actions }) =>
    [...flatActions(actions)].flatMap((action) =>
      action.type === 'LINK' && action.targetId !== null ? [action.targetId] : []
    )
  )
}

function actionVariableIds(action: InteractionAction): string[] {
  if (action.type === 'LINK') return action.transition ? motionVariableIds(action.transition) : []
  if (action.type === 'SET_VARIABLE')
    return compact([
      action.variableId,
      ...(action.value === null ? [] : variableValueReferences(action.value))
    ])
  if (action.type === 'CONDITIONAL')
    return action.blocks.flatMap(({ condition }) =>
      condition === null ? [] : variableValueReferences(condition)
    )
  return []
}

/** The variables `interactions` set, read, or time their transitions by. */
export function interactionVariableIds(interactions: readonly Interaction[]): string[] {
  return interactions.flatMap(({ trigger, actions }) => [
    ...(trigger.type === 'AFTER_TIMEOUT' ? compact([trigger.timeoutVariableId]) : []),
    ...[...flatActions(actions)].flatMap(actionVariableIds)
  ])
}

export interface InteractionReferenceMapper {
  /** The layer a link goes to now. */
  target?: (id: string) => string
  /**
   * The variable an interaction names now, or undefined for one let go: a time keeps its own
   * value, and an action that sets or reads the variable no longer does.
   */
  variable?: (id: string) => string | undefined
}

function mapValue(
  value: VariableValue | null,
  variable: (id: string) => string | undefined
): VariableValue | null {
  if (value === null) return null
  const mapped = new Map(variableValueReferences(value).map((id) => [id, variable(id)]))
  if ([...mapped.values()].includes(undefined)) return null
  return mapVariableValueReferences(value, (id) => mapped.get(id) ?? id)
}

function mapTrigger(
  trigger: InteractionTrigger,
  variable: (id: string) => string | undefined
): InteractionTrigger {
  if (trigger.type !== 'AFTER_TIMEOUT' || trigger.timeoutVariableId === undefined)
    return structuredClone(trigger)
  const { timeoutVariableId, ...timing } = trigger
  const mapped = variable(timeoutVariableId)
  return mapped === undefined ? timing : { ...timing, timeoutVariableId: mapped }
}

function mapAction(
  action: InteractionAction,
  references: Required<InteractionReferenceMapper>
): InteractionAction {
  const { target, variable } = references
  switch (action.type) {
    case 'LINK':
      return {
        ...structuredClone(action),
        targetId: action.targetId === null ? null : target(action.targetId),
        transition: action.transition && mapMotionVariables(action.transition, variable)
      }
    case 'SET_VARIABLE':
      return {
        type: action.type,
        variableId: action.variableId === null ? null : (variable(action.variableId) ?? null),
        value: mapValue(action.value, variable)
      }
    case 'CONDITIONAL':
      return {
        type: action.type,
        // A block whose condition lost a variable cannot be decided, so it goes with it: without
        // a condition it would always run.
        blocks: action.blocks.flatMap((block) => {
          const condition = mapValue(block.condition, variable)
          if (condition === null && block.condition !== null) return []
          return [{ condition, actions: block.actions.map((each) => mapAction(each, references)) }]
        })
      }
    default:
      return structuredClone(action)
  }
}

/** A copy of `interactions` naming other layers and variables; its ids stay. */
export function mapInteractionReferences(
  interactions: readonly Interaction[],
  { target = (id) => id, variable = (id) => id }: InteractionReferenceMapper
): Interaction[] {
  return interactions.map(({ id, trigger, actions }) => ({
    id,
    trigger: mapTrigger(trigger, variable),
    actions: actions.map((action) => mapAction(action, { target, variable }))
  }))
}
