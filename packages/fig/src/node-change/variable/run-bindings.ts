import type { GUID } from '@open-pencil/kiwi/fig'
import { guidToString, stringToGuid } from '@open-pencil/kiwi/fig/guid'
import type { TextBoundVariables } from '@open-pencil/scene-graph'

import { isTextRunBindingField } from './bindings'

/**
 * How a range's binding names what it binds: a variable by the GUID it is saved with, and a
 * token naming a variable the document lacks by that name, as written, so it reads back.
 */
function runBindingRef(ref: string, ids?: ReadonlyMap<string, GUID>): string {
  const saved = ids?.get(ref)
  if (saved) return guidToString(saved)
  return /^\d+:\d+$/.test(ref) ? guidToString(stringToGuid(ref)) : ref
}

/**
 * A range's bindings Figma has no parameter or paint for, such as the characters a spec's token
 * shows, by the GUID of the variable each names: OpenPencil keeps them in its plugin data on the
 * range's style override, as it keeps a layer's.
 */
export function openPencilRunBindings(
  bound: TextBoundVariables,
  ids?: ReadonlyMap<string, GUID>
): Record<string, string> {
  return Object.fromEntries(
    Object.entries(bound).flatMap(([field, variableId]) =>
      variableId && !isTextRunBindingField(field) && !field.startsWith('fills/')
        ? [[field, runBindingRef(variableId, ids)]]
        : []
    )
  )
}
