import type { ComponentPropDef } from '#fig/instance-overrides/types'
import { effectiveFigmaRawNodeFields, effectiveFigmaSourcePayload } from '#fig/source-metadata'

import { guidToString } from '@open-pencil/kiwi/fig/guid'
import type { SceneNode } from '@open-pencil/scene-graph'

import { materializeFigmaPayload, WHOLE_FIGMA_PAYLOAD } from '../payload'
import {
  applyColorVariableBinding,
  bindKiwiEffects,
  getOrCreatePropertyGuid,
  type KiwiNodeChange,
  type SceneNodeToKiwiContext
} from './context'
import { atLayerScale } from './missing-component'

/**
 * How a field a layer's file saved combines with the one the layer writes from its own state.
 * A saved field no rule names fills in where the layer wrote nothing, which is what keeps the
 * fields OpenPencil does not model.
 *
 * - `layer`: the layer's own, never the file's.
 * - `saved`: the file's, which replaces the layer's until an edit makes it stale
 *   (`EDITED_RAW_FIELDS`). `imported` limits that to a layer read from a file, and `replay`
 *   gives the value as it is written now.
 * - `kept`: the layer's own, written even at its default because the file wrote the field.
 */
type SavedFieldRule =
  | { readonly rule: 'layer' }
  | { readonly rule: 'saved'; readonly imported?: true; readonly replay?: SavedFieldReplay }
  | { readonly rule: 'kept'; readonly value: (node: SceneNode) => unknown }

type SavedFieldReplay = (
  context: SceneNodeToKiwiContext,
  node: SceneNode,
  fields: Partial<KiwiNodeChange>,
  localIdCounter: { value: number }
) => unknown

const LAYER: SavedFieldRule = { rule: 'layer' }
const SAVED: SavedFieldRule = { rule: 'saved' }
const SAVED_IMPORTED: SavedFieldRule = { rule: 'saved', imported: true }

/**
 * Saved paints keep the split between a paint's opacity and its color's alpha, which the scene
 * graph loses for layers resolved from component overrides. A bound color is the exception:
 * Figma draws the color a paint saves, so it takes what its variable resolves to now.
 */
function replayPaints(key: 'fillPaints' | 'strokePaints'): SavedFieldReplay {
  const list = key === 'fillPaints' ? 'fills' : 'strokes'
  return (context, node, fields) =>
    fields[key]?.map((paint, index) => {
      const field = `${list}/${index}/color`
      const bound = applyColorVariableBinding(context, node, paint, field)
      const resolved = node.boundVariables[field] ? node[list][index] : undefined
      return resolved
        ? { ...bound, color: context.safeColor(resolved.color), opacity: resolved.opacity }
        : bound
    })
}

/**
 * A set's saved definitions keep their other fields and take the ID its variants' specs and
 * copies name: a property whose GUID another record already has is written under a new one.
 */
const replayPropertyDefinitions: SavedFieldReplay = (context, node, fields, localIdCounter) => {
  const saved = fields.componentPropDefs
  if (node.type !== 'COMPONENT_SET' || !Array.isArray(saved)) return saved
  return saved.map((def: ComponentPropDef) =>
    def.id
      ? { ...def, id: getOrCreatePropertyGuid(context, guidToString(def.id), localIdCounter) }
      : def
  )
}

const replayMissingComponent: SavedFieldReplay = (_context, node, { symbolData }) =>
  symbolData && atLayerScale(node, symbolData)

/**
 * The dash a record writes: a layer's strokes draw with their own pattern, as they do with their
 * weight and alignment, and a layer without strokes keeps its pattern for the next stroke.
 */
export function nodeDashPattern(node: SceneNode): number[] {
  if (node.strokes.length === 0) return node.dashPattern
  return node.strokes[0].dashPattern ?? []
}

const SAVED_FIELD_RULES: Readonly<Record<string, SavedFieldRule>> = {
  // Structurally wrong if a stale saved value replaced the layer's.
  pageType: LAYER,
  sourceLibraryKey: LAYER,
  minSize: LAYER,
  maxSize: LAYER,
  // A layer's bindings are written from the variables it names now, under field names that can
  // differ from the saved ones for library variables; the saved maps are merged into them.
  variableConsumptionMap: LAYER,
  parameterConsumptionMap: LAYER,
  // Written interaction by interaction over the saved ones.
  prototypeInteractions: LAYER,

  fillPaints: { rule: 'saved', imported: true, replay: replayPaints('fillPaints') },
  strokePaints: { rule: 'saved', imported: true, replay: replayPaints('strokePaints') },
  // Saved effects keep what OpenPencil does not model, and take the layer's bindings.
  effects: {
    rule: 'saved',
    imported: true,
    replay: (context, node, fields) =>
      fields.effects ? bindKiwiEffects(context, node, fields.effects, true) : undefined
  },
  derivedTextData: SAVED_IMPORTED,
  textDecorationFillPaints: SAVED_IMPORTED,
  // Outlines Figma drew, and the network they came from.
  fillGeometry: SAVED,
  strokeGeometry: SAVED,
  vectorData: SAVED,
  componentPropDefs: { rule: 'saved', replay: replayPropertyDefinitions },
  componentPropRefs: SAVED,
  componentPropAssignments: SAVED,
  symbolData: { rule: 'saved', replay: replayMissingComponent },
  variantPropSpecs: SAVED,
  stateGroupPropertyValueOrders: SAVED,
  // FigJam text draws Noto emoji; a file's own set is written again.
  emojiImageSet: SAVED,

  strokeWeight: { rule: 'kept', value: (node) => node.strokeWeight },
  // Kiwi reads a missing alignment as centered.
  strokeAlign: { rule: 'kept', value: (node) => node.strokeAlign },
  miterLimit: { rule: 'kept', value: (node) => node.strokeMiterLimit },
  dashPattern: { rule: 'kept', value: nodeDashPattern },
  cornerSmoothing: { rule: 'kept', value: (node) => node.cornerSmoothing },
  textAutoResize: {
    rule: 'kept',
    value: (node) => (node.type === 'TEXT' ? node.textAutoResize : undefined)
  }
}

function ruleOf(field: string): SavedFieldRule | undefined {
  return Object.hasOwn(SAVED_FIELD_RULES, field) ? SAVED_FIELD_RULES[field] : undefined
}

/**
 * The fields a layer's file saved that no edit has made stale, for the length of writing one
 * record. A layer that writes a field from its own state whatever the file saved supersedes it.
 */
export class SavedFields {
  private readonly superseded = new Set<string>()

  constructor(private readonly fields: Readonly<Record<string, unknown>>) {}

  /** Whether the file saved `field` and no edit has made it stale. */
  has(field: string): boolean {
    return field in this.fields
  }

  value(field: string): unknown {
    return this.fields[field]
  }

  supersede(...fields: string[]): void {
    for (const field of fields) this.superseded.add(field)
  }

  /** The saved fields a record may still be written with. */
  written(): Readonly<Record<string, unknown>> {
    if (this.superseded.size === 0) return this.fields
    return Object.fromEntries(
      Object.entries(this.fields).filter(([field]) => !this.superseded.has(field))
    )
  }
}

/**
 * Resize reflowed this path-text node (glyphs regenerated, strokeGeometry
 * cleared). The raw strokeGeometry silhouettes are still at the pre-resize
 * size, so exporting them would paint stale full-size outlines.
 */
function isReflowedStrokedPathText(node: SceneNode): boolean {
  if (node.type !== 'TEXT' || node.textPathData === null) return false
  if ((node.derivedTextGlyphs?.length ?? 0) === 0 || node.textPathBox === null) return false
  if (node.strokeGeometry.length !== 0) return false
  // Only when the node has stroke paint but its baked silhouettes were
  // cleared by reflow (see resize.ts). Fill-only path text (no stroke paint,
  // so strokeGeometry is always empty) is untouched and keeps its raw
  // derivedTextData verbatim.
  //
  // This must key off live node.strokes, not rawNodeFields.strokeGeometry:
  // clearResizedRawGeometry (resize.ts) deletes that raw field on every
  // resize commit, so it's already gone by the time a reflowed node reaches
  // export and can never be used to detect reflow here.
  return node.strokes.length > 0
}

/**
 * An imported path-text node that was edited after import — moving/rotating
 * clears rawTransform (see clearEditedSourceMetadata), so the transform + size
 * are recomputed from the node's post-expand box (exportNodeTransform /
 * exportNodeSize). But the raw derivedTextData + baked silhouettes are still the
 * PRE-expand (un-shifted) payload — exporting them against the shifted box
 * re-triggers the import expand on reimport and drifts the node. Rebuild
 * derivedTextData from the live (shifted) glyphs and re-derive silhouettes,
 * exactly like the reflow path. rawTransform === null is the "edited" signal;
 * pristine nodes keep rawTransform and their raw payload verbatim.
 */
function isEditedPathText(node: SceneNode): boolean {
  return (
    node.type === 'TEXT' &&
    node.textPathData !== null &&
    // "Edited" = the raw transform no longer backs the node. Editing does not
    // clear source.fig.rawTransform directly; effectiveFigmaSourcePayload
    // derives it from source.editedFields, so ask that, not the raw field.
    effectiveFigmaSourcePayload(node).rawTransform === null &&
    (node.derivedTextGlyphs?.length ?? 0) > 0
  )
}

export function savedFieldsOf(node: SceneNode): SavedFields {
  const saved = new SavedFields(effectiveFigmaRawNodeFields(node))
  // The stale blobs never enter the file: silhouettes are re-derived from glyphs by Figma and
  // on reimport, and the text's own serialization rebuilt derivedTextData from the reflowed
  // glyphs, whose positions the saved one would replace.
  if (isReflowedStrokedPathText(node) || isEditedPathText(node))
    saved.supersede('strokeGeometry', 'derivedTextData')
  return saved
}

/**
 * Writes the `kept` fields the file saved and the layer left at their defaults. A layer's own
 * record and the instance claims that carry its fields both write them.
 */
export function applyKeptFields(node: SceneNode, nc: KiwiNodeChange, saved: SavedFields): void {
  for (const [field, rule] of Object.entries(SAVED_FIELD_RULES)) {
    if (rule.rule !== 'kept' || field in nc || !saved.has(field)) continue
    const value = rule.value(node)
    if (value !== undefined) Object.assign(nc, { [field]: value })
  }
}

/** Writes a record's saved fields over and around the ones the layer wrote, each by its rule. */
export function applySavedFields(
  context: SceneNodeToKiwiContext,
  node: SceneNode,
  nc: KiwiNodeChange,
  saved: SavedFields,
  localIdCounter: { value: number }
): void {
  const fields = materializeFigmaPayload(
    saved.written(),
    context.blobs,
    WHOLE_FIGMA_PAYLOAD
  ) as Partial<KiwiNodeChange>
  for (const field of Object.keys(fields)) {
    const rule = ruleOf(field)
    if (rule?.rule === 'layer') continue
    if (rule?.rule === 'saved' && (!rule.imported || node.source.id)) {
      const value = rule.replay ? rule.replay(context, node, fields, localIdCounter) : fields[field]
      if (value !== undefined) {
        Object.assign(nc, { [field]: value })
        continue
      }
    }
    if (field in nc) continue
    Object.assign(nc, { [field]: fields[field] })
  }
}
