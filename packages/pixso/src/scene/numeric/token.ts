import { isEqual } from 'es-toolkit'

import type { RuntimeMessage as R } from '@open-pencil/kiwi/schema-runtime'
import type { SceneNode as N } from '@open-pencil/scene-graph'

import { ownValues, neutralData, plainStyles, type assignedVariantScope } from '../assigned-values'
import type { Context as BaseContext } from '../fixed-control'
import type { PixsoVariables } from '../variables'
import { guid, list, record } from '../wire'
import { only } from './snapshot'

export type Context = BaseContext & { variables: PixsoVariables; witnessed: (n: N) => boolean }

// The alias may replace only an explicitly blank, unstyled literal fallback.
function blankAssignment(r: R, scope: NonNullable<ReturnType<typeof assignedVariantScope>>) {
  const rows = list(r.componentPropAssignment),
    [text, flag] = rows.map(record)
  if (
    rows.length !== 2 ||
    !text ||
    !flag ||
    r.componentPropAssignments ||
    text.isDeleted ||
    !only(text, 'defID', 'value', 'varValue', 'isDeleted')
  )
    return undefined
  const def = scope.get(guid(text.defID) ?? ''),
    data = record(text.varValue),
    blank = record(record(text.value)?.textValue)
  if (
    def?.type !== 'TEXT' ||
    blank?.characters !== '' ||
    !isEqual(text.value, { textValue: blank }) ||
    !plainStyles(blank, '') ||
    !neutralData(blank, { x: 0, y: 0 })
  )
    return undefined
  return { def, data, flag }
}

function assetReference(data: R | undefined) {
  const asset = record(record(record(data?.value)?.alias)?.assetRef),
    key = asset?.key,
    version = asset?.version
  if (
    typeof key !== 'string' ||
    !key ||
    typeof version !== 'string' ||
    !version ||
    !isEqual(data, {
      dataType: 'ALIAS',
      resolvedDataType: 'TEXT_DATA',
      value: { alias: { assetRef: { key, version } } }
    })
  )
    return undefined
  return { key, version }
}

export function assignedToken(
  ctx: Context,
  r: R,
  scope: NonNullable<ReturnType<typeof assignedVariantScope>>,
  t: N
) {
  const assignment = blankAssignment(r, scope)
  if (!assignment) return undefined
  const { def, data, flag } = assignment
  const asset = assetReference(data)
  if (!asset) return undefined
  const { key, version } = asset
  const token = ctx.variables.singleString(key, version),
    literal = ownValues({ componentPropAssignment: [flag] }, scope)
  if (
    !token ||
    !literal ||
    !ctx.witnessed(t) ||
    token.text !== t.text ||
    ctx.graph.resolveStringVariableForNode(t.id, token.variableId) !== t.text ||
    t.boundVariables.text
  )
    return undefined
  return {
    id: def.id,
    variableId: token.variableId,
    assetRef: { key, version },
    assignments: { ...literal, [def.id]: '' }
  }
}
