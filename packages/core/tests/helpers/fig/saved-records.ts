import { parseFigBuffer } from '@open-pencil/fig'
import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import { expectDefined } from '@open-pencil/test-support/assert'

export function savedRecord(bytes: Uint8Array, name: string): NodeChange {
  const { nodeChanges } = parseFigBuffer(bytes.slice().buffer)
  return expectDefined(
    nodeChanges.find((record) => record.name === name),
    name
  )
}

export function aliasGuids(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.flatMap(aliasGuids)
  }
  if (value === null || typeof value !== 'object') {
    return []
  }
  const own =
    'alias' in value &&
    typeof value.alias === 'object' &&
    value.alias !== null &&
    'guid' in value.alias &&
    typeof value.alias.guid === 'object' &&
    value.alias.guid !== null &&
    'sessionID' in value.alias.guid &&
    'localID' in value.alias.guid
      ? [`${String(value.alias.guid.sessionID)}:${String(value.alias.guid.localID)}`]
      : []
  return [...own, ...Object.values(value).flatMap(aliasGuids)]
}
