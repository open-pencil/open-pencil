import type { GUID } from '@open-pencil/kiwi/fig'
import type { NodeChange, VariableConsumptionEntry } from '@open-pencil/kiwi/fig/codec'
import { isUnsetGuid, UNSET_GUID } from '@open-pencil/kiwi/fig/guid'
import type { Matrix, Vector } from '@open-pencil/scene-graph/primitives'

export interface VariableConsumptionMapFields {
  variableConsumptionMap?: { entries?: VariableConsumptionEntry[] }
  [key: string]: unknown
}

export interface SymbolOverride extends VariableConsumptionMapFields {
  guidPath?: { guids?: GUID[] }
  overriddenSymbolID?: GUID
  componentPropAssignments?: ComponentPropAssignment[]
}

export interface SymbolData {
  uniformScaleFactor?: number
  symbolID?: GUID
  symbolOverrides?: SymbolOverride[]
}

/** The Kiwi codec types only `symbolID`; the remaining symbol fields are read through here. */
export function symbolDataOf(record: NodeChange): SymbolData | undefined {
  return record.symbolData
}

export function symbolOverridesOf(record: NodeChange): readonly SymbolOverride[] {
  return symbolDataOf(record)?.symbolOverrides ?? []
}

/** The values an instance's record derives for its layers, by layer path. */
export function derivedSymbolDataOf(record: NodeChange): readonly DerivedSymbolOverride[] {
  return (record.derivedSymbolData as DerivedSymbolOverride[] | undefined) ?? []
}

export function uniformScaleOf(record: NodeChange): number {
  return symbolDataOf(record)?.uniformScaleFactor ?? 1
}

/** A record's saved override payloads are partial records; visit the record and all of them. */
export function forEachOverrideRecord(
  record: NodeChange,
  visit: (record: NodeChange, override?: SymbolOverride) => void,
  override?: SymbolOverride
): void {
  visit(record, override)
  for (const nested of symbolOverridesOf(record)) forEachOverrideRecord(nested, visit, nested)
}

export interface ComponentPropRef {
  defID?: GUID
  componentPropNodeField: string
}

export type ComponentPropTextValue = string | { characters?: string }

export type ComponentPropValue = {
  boolValue?: boolean
  textValue?: ComponentPropTextValue
  textDataValue?: { characters?: string }
  guidValue?: GUID
  /** A slot's content frame; the all-ones GUID means the component's own content. */
  slotContentIdValue?: { guid?: GUID }
}

/** Figma's slot value for "the component's own content", the default of every slot property. */
export const DEFAULT_SLOT_CONTENT: Readonly<GUID> = UNSET_GUID

/** The content frame a slot value names, unless it names the component's own content. */
export function assignedSlotContent(value: ComponentPropValue | undefined): GUID | undefined {
  const guid = value?.slotContentIdValue?.guid
  if (!guid) return undefined
  return isUnsetGuid(guid) ? undefined : guid
}

export interface ComponentPropAssignment {
  defID?: GUID
  value?: ComponentPropValue
  varValue?: {
    value?: {
      boolValue?: boolean
      textValue?: string
      textDataValue?: { characters?: string }
      symbolIdValue?: { guid?: GUID }
      slotContentIdValue?: { guid?: GUID }
    }
  }
}

export interface DerivedSymbolOverride {
  guidPath?: { guids?: GUID[] }
  size?: Vector
  transform?: Matrix
  fontSize?: number
  lineHeight?: NodeChange['lineHeight']
  letterSpacing?: NodeChange['letterSpacing']
  strokeWeight?: number
  derivedTextData?: NodeChange['derivedTextData']
  vectorData?: NodeChange['vectorData']
  fillGeometry?: NodeChange['fillGeometry']
  strokeGeometry?: NodeChange['strokeGeometry']
}

export interface ComponentPropDef {
  id?: GUID
  name?: string
  initialValue?: ComponentPropValue
  /** The ancestor's definition this copies, whose fields fill in those it leaves out. */
  parentPropDefId?: GUID
  type?: number
}

/**
 * How deeply layers may nest, counting each instance's component as a level. Figma's documents
 * nest tens of levels; reading goes one call deeper for each, so the bound keeps a damaged file
 * from exhausting the stack.
 */
export const MAX_LAYER_DEPTH = 256
