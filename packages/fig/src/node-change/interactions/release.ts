import { symbolOverridesOf } from '#fig/instance-overrides/types'
import * as v from 'valibot'

import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import { guidToString, isUnsetGuid } from '@open-pencil/kiwi/fig/guid'
import { isRecord } from '@open-pencil/std/records'

import type { KiwiNodeChange } from '../export/context'
import { guidSchema } from '../slides/schema'

function withoutTargets(actions: unknown, written: ReadonlySet<string>): unknown {
  if (!Array.isArray(actions)) return actions
  return actions.map((action: unknown) => {
    if (!isRecord(action)) return action
    if (Array.isArray(action.conditionalActions))
      return {
        ...action,
        conditionalActions: action.conditionalActions.map((block: unknown) =>
          isRecord(block) ? { ...block, actions: withoutTargets(block.actions, written) } : block
        )
      }
    // Read apart from what the action does, which OpenPencil may not know.
    const target = v.safeParse(guidSchema, action.transitionNodeID)
    // An unset target is no layer left out: it says the instance lets go of its component's.
    if (!target.success || isUnsetGuid(target.output) || written.has(guidToString(target.output)))
      return action
    const { transitionNodeID: _, ...rest } = action
    return rest
  })
}

function releaseIn(record: NodeChange, written: ReadonlySet<string>): void {
  if (Array.isArray(record.prototypeInteractions))
    record.prototypeInteractions = record.prototypeInteractions.map((interaction) =>
      isRecord(interaction)
        ? { ...interaction, actions: withoutTargets(interaction.actions, written) }
        : interaction
    )
  for (const override of symbolOverridesOf(record)) releaseIn(override, written)
}

/**
 * Lets go of the layers that interactions in `records` go to and `records` leave out, for records
 * that go to another document, where such a layer's GUID could name another layer.
 */
export function releaseUnwrittenTargets(records: readonly KiwiNodeChange[]): void {
  const written = new Set(records.flatMap(({ guid }) => (guid ? [guidToString(guid)] : [])))
  for (const record of records) releaseIn(record, written)
}
