import { isEmptyObject } from 'es-toolkit/predicate'

import type { GUID } from '@open-pencil/kiwi/fig'
import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import { guidToString, stringToGuid, UNSET_GUID } from '@open-pencil/kiwi/fig/guid'
import type {
  CharacterStyleOverride,
  SceneNode,
  TextBoundVariables
} from '@open-pencil/scene-graph'
import { OPEN_PENCIL_PLUGIN_DATA, withPluginData } from '@open-pencil/scene-graph/plugin-data'

import {
  exportedStyleReference,
  withColorVariable,
  type SceneNodeToKiwiContext
} from '../export/context'
import { isTextRunBindingField, textRunVariableEntries } from '../variable/bindings'
import { textStyleOverrides } from './data-export'

/** The identities a document's records are written with. */
export type TextRunReferenceContext = Pick<
  SceneNodeToKiwiContext,
  'graph' | 'nodeIdToGuid' | 'varIdToGuid' | 'styleNodeIds' | 'styleReferences'
>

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
function openPencilRunBindings(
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

function applyRunReferences(
  context: TextRunReferenceContext,
  node: SceneNode,
  override: NodeChange,
  style: CharacterStyleOverride
): void {
  const guid = (id: string) => context.nodeIdToGuid?.get(id) ?? stringToGuid(id)
  const link = style.hyperlink
  if (link)
    override.hyperlink = link.type === 'URL' ? { url: link.value } : { guid: guid(link.value) }
  // The unset GUID writes a range that leaves the text's style.
  if (style.textStyleId !== undefined) {
    override.styleIdForText = style.textStyleId
      ? exportedStyleReference(context, style.textStyleId)
      : { guid: { ...UNSET_GUID } }
  }
  if (style.fillStyleId !== undefined) {
    override.styleIdForFill = style.fillStyleId
      ? exportedStyleReference(context, style.fillStyleId)
      : { guid: { ...UNSET_GUID } }
  }
  const entries = textRunVariableEntries(
    node,
    style.boundVariables ?? {},
    context.graph,
    context.varIdToGuid
  )
  // Figma writes a range's text bindings as parameters, and its paints' on the paints.
  if (entries.length > 0) override.parameterConsumptionMap = { entries }
  if (override.fillPaints) {
    override.fillPaints = override.fillPaints.map((paint, index) =>
      withColorVariable(context, paint, style.boundVariables?.[`fills/${index}/color`])
    )
  }
}

/**
 * Writes what each range of a text refers to into its style override: its link, the styles it
 * uses in place of the text's, and its bindings, all of which name other records.
 */
export function applyTextRunReferences(
  context: TextRunReferenceContext,
  node: SceneNode,
  textData: NonNullable<NodeChange['textData']>
): void {
  const table = textData.styleOverrideTable
  if (!table) return
  const styles = new Map(textStyleOverrides(node).map(({ id, style }) => [id, style]))
  const own: Record<string, Record<string, string>> = {}
  for (const override of table) {
    const style = styles.get(override.styleID as number)
    if (!style) continue
    applyRunReferences(context, node, override, style)
    const bound = openPencilRunBindings(style.boundVariables ?? {}, context.varIdToGuid)
    if (!isEmptyObject(bound)) own[String(override.styleID)] = bound
  }
  // On the text's own record, where OpenPencil keeps what Figma has no field for.
  node.pluginData = withPluginData(
    node.pluginData,
    OPEN_PENCIL_PLUGIN_DATA.textRunBindings,
    isEmptyObject(own) ? undefined : own
  )
}
