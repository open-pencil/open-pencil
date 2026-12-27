import type { ComponentPropertyDefinition, SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import {
  behaviourContract,
  behaviourOwner,
  behaviourProperties,
  booleanBinding,
  hasBehaviour,
  groupLabel,
  isOverlayKind,
  layerPath,
  listingEntries,
  listingPart,
  partBinding,
  readBehaviour,
  textBinding,
  type Behaviour,
  type ListingPart
} from '@open-pencil/scene-graph/behaviours'
import { findComponentPropertyTargets } from '@open-pencil/scene-graph/components'
import { instanceMainComponent } from '@open-pencil/scene-graph/instances'
import { slotPropertyId } from '@open-pencil/scene-graph/slots'

/** A boolean value of a control and the property that draws it. */
export interface BooleanModel {
  definition: ComponentPropertyDefinition
  on?: string
  off?: string
  /** The value as the document's instance draws it. */
  designed: boolean
}

/** The variant property that draws a control's interaction states. */
export interface StatesModel {
  name: string
  values: NonNullable<Behaviour['states']>
  /** The value the instance shows at rest. */
  rest: string | undefined
  /** Whether the document's instance is drawn disabled. */
  designedDisabled: boolean
  /** Whether the document's instance is drawn invalid. */
  designedInvalid: boolean
}

/** An instance with a behaviour below a root layer: its values, states, and bound layers. */
export interface ControlModel {
  /** The instance's layer path below the root. */
  path: string
  kind: Behaviour['kind']
  behaviour: Behaviour
  booleans: Record<string, BooleanModel>
  states: StatesModel | null
  /** Each bound part's slot frame, by part id, as a layer path below the root. */
  parts: Record<string, string>
  /** Each bound text value's text layer, by value id, as a layer path below the root. */
  texts: Record<string, { path: string; designed: string }>
  /** The children of the items slot that are controls themselves, in order. */
  items: ControlModel[]
  /**
   * Layers the control decides to show, which the design may hide: tab panels, or a
   * collapsible's content, as layer paths below the root.
   */
  reveal: string[]
  /** For tabs, each panel's layer path, in order. */
  panels: string[]
  /** For tabs, each trigger's layer path, in order. */
  triggers: string[]
  /**
   * For a select or a dropdown menu, the items of its content, in order: each one's layer path,
   * and the words it reads, which a select takes as its value.
   */
  options: OptionModel[]
  /** For a select or a dropdown menu, the layers of its content that are no items. */
  listing: ListingModel[]
}

/**
 * A group, label, or separator of a menu's or a select's content, which no one chooses. A group
 * names the label that names it, as a layer path below the root.
 */
export interface ListingModel {
  path: string
  part: ListingPart
  labelledBy?: string
}

/** An item of an overlay's content, which a person chooses. */
export interface OptionModel {
  path: string
  text: string
}

/**
 * The words a layer reads: its own, when it is text, or its shown text layers' joined in order.
 * Text under a hidden layer is not shown either, so it reads none.
 */
function wordsOf(graph: SceneGraph, node: SceneNode): string {
  if (node.type === 'TEXT') return node.text
  // The tree is depth-first, so a hidden layer's subtree is every deeper layer that follows it.
  let hidden = Infinity
  return graph
    .flattenTree(node.id)
    .flatMap(({ node: layer, depth }) => {
      if (depth > hidden) return []
      hidden = layer.visible ? Infinity : depth
      return layer.type === 'TEXT' && layer.visible ? [layer.text] : []
    })
    .join(' ')
}

function designedBoolean(
  graph: SceneGraph,
  instance: SceneNode,
  definition: ComponentPropertyDefinition,
  on: string | undefined
): boolean {
  if (definition.type === 'BOOLEAN') {
    const assignments = instance.componentPropertyAssignments
    const value = Object.hasOwn(assignments, definition.id)
      ? assignments[definition.id]
      : definition.defaultValue
    return value === 'true'
  }
  return instanceMainComponent(graph, instance)?.componentPropertyValues[definition.name] === on
}

function statesModel(
  graph: SceneGraph,
  instance: SceneNode,
  owner: SceneNode,
  behaviour: Behaviour
): StatesModel | null {
  const states = behaviour.states
  const definition = states
    ? behaviourProperties(graph, owner).find(
        (item) => item.id === states.propertyId && item.type === 'VARIANT'
      )
    : undefined
  if (!states || !definition) return null
  const authored = instanceMainComponent(graph, instance)?.componentPropertyValues[definition.name]
  return {
    name: definition.name,
    values: states,
    rest: states.rest ?? authored,
    designedDisabled: !!states.disabled && authored === states.disabled,
    designedInvalid: !!states.invalid && authored === states.invalid
  }
}

/**
 * The frames an instance binds to slot properties, which its parts are. A slot may sit inside
 * another, as a slider's range in its track: Figma keeps both in the component and makes the
 * inner one part of the outer one's content in an instance, so the search goes through slots
 * but not into nested instances, which are controls of their own.
 */
function partFrames(graph: SceneGraph, instance: SceneNode): SceneNode[] {
  const frames: SceneNode[] = []
  const visit = (node: SceneNode): void => {
    for (const child of graph.getChildren(node.id)) {
      if (slotPropertyId(child)) frames.push(child)
      if (child.type !== 'INSTANCE') visit(child)
    }
  }
  visit(instance)
  return frames
}

function controlModel(graph: SceneGraph, rootId: string, instance: SceneNode): ControlModel | null {
  const component = instanceMainComponent(graph, instance)
  const owner = component && behaviourOwner(graph, component)
  const behaviour = owner && readBehaviour(owner)
  if (!owner || !behaviour) return null
  const path = layerPath(graph, rootId, instance.id)
  const properties = behaviourProperties(graph, owner)
  const booleans: Record<string, BooleanModel> = {}
  for (const valueId of Object.keys(behaviour.booleans)) {
    const binding = booleanBinding(behaviour, valueId)
    const definition = properties.find((item) => item.id === binding?.propertyId)
    if (!binding || !definition) continue
    booleans[valueId] = {
      definition,
      on: binding.on,
      off: binding.off,
      designed: designedBoolean(graph, instance, definition, binding.on)
    }
  }
  const frames = partFrames(graph, instance)
  const parts = Object.fromEntries(
    Object.entries(behaviour.parts).flatMap(([partId, propertyId]) => {
      const frame = frames.find((item) => slotPropertyId(item) === propertyId)
      return frame ? [[partId, layerPath(graph, rootId, frame.id)]] : []
    })
  )
  const texts = Object.fromEntries(
    Object.keys(behaviour.texts).flatMap((valueId) => {
      const propertyId = textBinding(behaviour, valueId)
      const target = propertyId
        ? findComponentPropertyTargets(graph, instance, propertyId).find(
            (item) => item.node.type === 'TEXT'
          )
        : undefined
      return target
        ? [
            [
              valueId,
              { path: layerPath(graph, rootId, target.node.id), designed: target.node.text }
            ]
          ]
        : []
    })
  )
  const frameOf = (partId: string) => {
    const propertyId = partBinding(behaviour, partId)
    return propertyId ? frames.find((item) => slotPropertyId(item) === propertyId) : undefined
  }
  const itemsPart = behaviourContract(behaviour.kind).parts.find((part) => part.items)
  const itemsFrame = itemsPart ? frameOf(itemsPart.id) : undefined
  const items = (itemsFrame ? graph.getChildren(itemsFrame.id) : []).flatMap((child) => {
    const item = controlModel(graph, rootId, child)
    return item ? [item] : []
  })
  const childPaths = (frame: SceneNode | undefined) =>
    (frame ? graph.getChildren(frame.id) : []).map((child) => layerPath(graph, rootId, child.id))
  const panels = behaviour.kind === 'tabs' ? childPaths(frameOf('panels')) : []
  // The slot whose children are a menu's or a select's items: its content, or a select's viewport.
  const optionsPart = listingPart(behaviour.kind, (partId) => !!frameOf(partId))
  const optionsFrame = optionsPart && frameOf(optionsPart.id)
  // Its groups' items are items too; its labels and separators are not.
  const entries = optionsFrame ? listingEntries(graph, optionsFrame.id) : []
  const options = entries.flatMap(({ node, part }) =>
    part === 'item' ? [{ path: layerPath(graph, rootId, node.id), text: wordsOf(graph, node) }] : []
  )
  const listing = entries.flatMap(({ node, part }): ListingModel[] => {
    if (part === 'item') return []
    const path = layerPath(graph, rootId, node.id)
    const label = part === 'group' ? groupLabel(graph, node.id) : undefined
    return [label ? { path, part, labelledBy: layerPath(graph, rootId, label.id) } : { path, part }]
  })
  // A collapsible's or an overlay's content shows while it is open, wherever the design hides it.
  const content =
    behaviour.kind === 'collapsible' || isOverlayKind(behaviour.kind)
      ? frameOf('content')
      : undefined
  return {
    path,
    kind: behaviour.kind,
    behaviour,
    booleans,
    states: statesModel(graph, instance, owner, behaviour),
    parts,
    texts,
    items,
    reveal: content ? [layerPath(graph, rootId, content.id)] : panels,
    panels,
    triggers: behaviour.kind === 'tabs' ? childPaths(frameOf('list')) : [],
    options,
    listing
  }
}

/**
 * The controls below a root layer, by layer path, outermost first. Items of a group are listed
 * both in the group's `items` and on their own, since each keeps its own state. Preview runs
 * them as live islands; export generates components from them.
 */
export function behaviourControls(graph: SceneGraph, rootId: string): Map<string, ControlModel> {
  const controls = new Map<string, ControlModel>()
  const visit = (node: SceneNode) => {
    if (hasBehaviour(graph, node)) {
      const control = controlModel(graph, rootId, node)
      if (control) controls.set(control.path, control)
    }
    for (const child of graph.getChildren(node.id)) visit(child)
  }
  const root = graph.getNode(rootId)
  if (root) visit(root)
  return controls
}

/**
 * A control as its instance draws it at rest, with what only its open overlay draws. An overlay
 * may draw its content, and the items and controls in it, only in its Open variant, so its
 * listing comes from `opened`, the same control found where its overlays show open, and so do
 * the parts and texts the rest state does not draw. Its values and states stay as `designed`
 * draws them, which is how it starts.
 */
function withOpenContent(designed: ControlModel, opened: ControlModel): ControlModel {
  const either = <T>(rest: T[], open: T[]) => (rest.length > 0 ? rest : open)
  return {
    ...designed,
    parts: { ...opened.parts, ...designed.parts },
    texts: { ...opened.texts, ...designed.texts },
    items: either(designed.items, opened.items),
    reveal: either(designed.reveal, opened.reveal),
    panels: either(designed.panels, opened.panels),
    triggers: either(designed.triggers, opened.triggers),
    options: opened.options,
    listing: opened.listing
  }
}

/**
 * The controls of a root whose overlays may draw content only while open: `designed`, each
 * control as it is drawn where it is first found, and `opened`, as they are found with every
 * overlay shown open. A control only open content holds, such as a switch in a popover, starts
 * as that content draws it. Both are keyed by layer path, which an overlay's variant switch keeps.
 */
export function openedControls(
  designed: ReadonlyMap<string, ControlModel>,
  opened: ReadonlyMap<string, ControlModel>
): Map<string, ControlModel> {
  const controls = new Map<string, ControlModel>()
  for (const [path, control] of designed) {
    const open = opened.get(path)
    controls.set(path, open ? withOpenContent(control, open) : control)
  }
  for (const [path, control] of opened) if (!controls.has(path)) controls.set(path, control)
  return controls
}

/** A control's boolean value, if the behaviour binds it. */
export function booleanOf(control: ControlModel, valueId: string): BooleanModel | undefined {
  return Object.hasOwn(control.booleans, valueId) ? control.booleans[valueId] : undefined
}
