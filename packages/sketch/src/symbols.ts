import { isEqual, sortBy } from 'es-toolkit'

import type { SceneNode } from '@open-pencil/scene-graph'
import {
  createInstance,
  INSTANCE_OVERRIDE_FIELDS,
  recordInstanceOverride,
  findCopy,
  swapInstanceComponent
} from '@open-pencil/scene-graph/instances'

import { styleLinks } from './assets'
import { addSource, count, mask, placement, styled, type Build } from './fields'
import type { FileFormat, SketchLayerOf, SketchOverride, SketchOverrideValue } from './model'
import { solidPaint } from './style'
import { textColor, textStyleAlignment, textStyleFields } from './text'

type Instance = SketchLayerOf<'symbolInstance'>

interface Override {
  /** Sketch layer IDs from the instance down, each inside the symbol the one before it shows. */
  path: string[]
  property: string
  value: SketchOverrideValue
}

/** `overrideName` is the layer path joined by `/`, an underscore, then the property. */
function parseOverride(override: SketchOverride): Override | null {
  const split = override.overrideName.indexOf('_')
  if (split <= 0) return null
  const value = override.value
  return {
    path: override.overrideName.slice(0, split).split('/'),
    property: override.overrideName.slice(split + 1),
    value
  }
}

function isColor(value: SketchOverrideValue): value is FileFormat.Color {
  return typeof value === 'object' && value._class === 'color'
}

function isImage(value: SketchOverrideValue): value is FileFormat.FileRef | FileFormat.DataRef {
  return typeof value === 'object' && value._class !== 'color'
}

/**
 * The copy an override's path names: Sketch layer IDs, each inside the copy of the nested instance
 * the one before it names. An ID kept by several symbols names the layer of whichever symbol the
 * copy shows.
 */
function resolve(
  build: Build,
  instance: SceneNode,
  path: readonly string[]
): SceneNode | undefined {
  let current: SceneNode | undefined = instance
  for (const layerId of path) {
    const within: SceneNode | undefined = current
    if (!within) return undefined
    current = (build.sources.get(layerId) ?? [])
      .map((sourceId) => findCopy(build.graph, within, sourceId))
      .find((copy) => copy !== undefined)
  }
  return current
}

function update(build: Build, target: SceneNode, changes: Partial<SceneNode>) {
  build.graph.updateNode(target.id, changes)
  recordInstanceOverride(build.graph, target.id, Object.keys(changes))
}

/** A colour override on the fill at `index`, bound to its colour variable where it names one. */
function fillColor(build: Build, target: SceneNode, index: number, value: FileFormat.Color) {
  if (index >= target.fills.length) return
  const fills = target.fills.map((fill, at) =>
    at === index ? { ...solidPaint(value), visible: fill.visible, blendMode: fill.blendMode } : fill
  )
  const key = `fills/${index}/color`
  const variable = value.swatchID ? build.assets.variables.get(value.swatchID) : undefined
  const { [key]: _old, ...bindings } = target.boundVariables
  update(build, target, {
    fills,
    boundVariables: variable ? { ...bindings, [key]: variable } : bindings
  })
}

type Apply = (build: Build, target: SceneNode, value: SketchOverrideValue) => boolean

/** The text an override sets, in the style the text starts with, as Sketch sets it. */
const applyText: Apply = (build, target, value) => {
  if (typeof value !== 'string') return false
  update(build, target, { text: value, styleRuns: [] })
  build.overriddenTexts.add(target.id)
  return true
}

/** A swap to another symbol; no symbol hides the nested instance. */
const applySymbol: Apply = (build, target, value) => {
  if (typeof value !== 'string') return false
  if (value === '') update(build, target, { visible: false })
  else swapSymbol(build, target, value)
  return true
}

const applyImage: Apply = (build, target, value) => {
  const hash = isImage(value) ? build.images.hash(value) : undefined
  if (!hash) return false
  const fills = target.fills.map((fill) =>
    fill.type === 'IMAGE' ? { ...fill, imageHash: hash } : fill
  )
  update(build, target, { fills })
  return true
}

const applyLayerStyle: Apply = (build, target, value) => {
  const style = typeof value === 'string' ? build.assets.layerStyles.get(value) : undefined
  if (typeof value !== 'string' || !style) return false
  const fields = styled(style.value, target, build)
  const linked = styleLinks(build.assets, value, fields)
  update(build, target, { ...fields, ...linked })
  return true
}

const applyTextStyle: Apply = (build, target, value) => {
  if (typeof value !== 'string') return false
  const style = build.assets.textStyles.get(value)?.value.textStyle
  if (!style) return false
  const attributes = style.encodedAttributes
  const color = textColor(attributes, build.assets.variables)
  const { 'fills/0/color': _old, ...bindings } = target.boundVariables
  update(build, target, {
    ...textStyleFields(attributes, build.fonts),
    ...textStyleAlignment(style),
    styleRuns: [],
    fills: color.fills,
    boundVariables: { ...bindings, ...color.boundVariables },
    textStyleId: build.assets.styles.get(value)?.text?.id ?? null
  })
  build.overriddenTexts.add(target.id)
  return true
}

/** A colour override on the fill at `index`. */
const applyFillColor =
  (index: number): Apply =>
  (build, target, value) => {
    if (!isColor(value)) return false
    fillColor(build, target, index, value)
    return true
  }

const OVERRIDES = new Map<string, Apply>([
  ['stringValue', applyText],
  ['symbolID', applySymbol],
  ['image', applyImage],
  ['layerStyle', applyLayerStyle],
  ['textStyle', applyTextStyle],
  ['fillColor', applyFillColor(0)],
  ['textColor', applyFillColor(0)]
])

/** Applies one override to the copy it names; false for a property this reader does not apply. */
function applyOverride(build: Build, target: SceneNode, { property, value }: Override): boolean {
  const colorFill = /^color:fill-(\d+)$/u.exec(property)
  const apply = colorFill ? applyFillColor(Number(colorFill[1])) : OVERRIDES.get(property)
  return apply ? apply(build, target, value) : false
}

/** Swaps a nested instance's symbol, once the symbol it swaps to is complete. */
function swapSymbol(build: Build, target: SceneNode, symbolID: string) {
  const componentId = build.components.get(symbolID)
  if (target.type !== 'INSTANCE' || !componentId) return
  completeComponent(build, componentId)
  swapInstanceComponent(build.graph, target.id, componentId)
}

/**
 * Applies an instance's overrides: swaps first, outermost first, so the layers the others name are
 * the ones the swaps put there.
 */
function applyOverrides(build: Build, instance: SceneNode, values: readonly SketchOverride[]) {
  const overrides = values.flatMap((value) => parseOverride(value) ?? [])
  const ordered = sortBy(overrides, [
    (override) => (override.property === 'symbolID' ? 0 : 1),
    (override) => override.path.length
  ])
  for (const override of ordered) {
    const target = resolve(build, instance, override.path)
    if (!target || !applyOverride(build, target, override))
      count(build, `override ${override.property}`)
  }
}

/** Records the fields the instance sets for itself, which syncing with its component keeps. */
function recordOwnFields(build: Build, instance: SceneNode, component: SceneNode) {
  const own = INSTANCE_OVERRIDE_FIELDS.filter(
    (field) => !isEqual(instance[field], component[field])
  )
  recordInstanceOverride(build.graph, instance.id, own)
}

/**
 * An instance's own fields: its place and how it follows resizing, its opacity and blend mode, and
 * no fills unless its symbol asks for its background in instances. A symbol's
 * source clips as an artboard does, but its instances show what overflows them (sketchtool 2025.3).
 */
function instanceFields(build: Build, layer: Instance): Partial<SceneNode> {
  const master = build.masters.get(layer.symbolID)
  const { opacity, blendMode } = styled(layer.style, layer.frame, build)
  const fields: Partial<SceneNode> = {
    ...placement(layer),
    ...mask(layer),
    opacity,
    blendMode,
    clipsContent: false
  }
  // A symbol's fills are its background: its background colour before format 182, its style's
  // fills from then on, as `sketchtool migrate` moves it.
  if (master && !master.includeBackgroundColorInInstance) fields.fills = []
  return fields
}

/** Replaces the layer standing in for an instance with the instance, its overrides applied. */
function populate(build: Build, standInId: string) {
  const layer = build.pending.get(standInId)
  const standIn = build.graph.getNode(standInId)
  if (!layer || !standIn?.parentId) return
  build.pending.delete(standInId)
  const parentId = standIn.parentId
  const componentId = build.components.get(layer.symbolID)
  const component = componentId ? build.graph.getNode(componentId) : undefined
  if (!component) {
    count(build, 'symbolInstance without its symbol')
    build.graph.deleteNode(standInId)
    return
  }
  completeComponent(build, component.id)
  const index = build.graph.getNode(parentId)?.childIds.indexOf(standInId) ?? -1
  const instance = createInstance(build.graph, component.id, parentId, {
    ...instanceFields(build, layer),
    // How the auto layout holding it, from Smart Layout or a stack, places it.
    layoutPositioning: standIn.layoutPositioning,
    layoutAlignSelf: standIn.layoutAlignSelf,
    layoutGrow: standIn.layoutGrow
  })
  build.graph.deleteNode(standInId)
  if (!instance) {
    count(build, 'symbolInstance inside its own symbol')
    return
  }
  if (index >= 0) build.graph.insertChildAt(instance.id, parentId, index)
  addSource(build, layer.do_objectID, instance.id)
  recordOwnFields(build, instance, component)
  applyOverrides(build, instance, layer.overrideValues)
}

/** Populates the instances inside a component, so instances of it copy finished layers. */
function completeComponent(build: Build, componentId: string) {
  for (const standInId of build.pending.keys()) {
    if (build.graph.isDescendant(standInId, componentId)) populate(build, standInId)
  }
}

/** Replaces every stand-in with its instance, inner ones first. */
export function populateInstances(build: Build) {
  for (const standInId of build.pending.keys()) populate(build, standInId)
}
