import type { StateElement, StateNode } from '#dom-css/behaviours/states/types'

import type { ShaderPreset } from '@open-pencil/scene-graph/shaders'

import type { InputLayers } from './fields'
import type { ComponentBinding, ComponentElement, ComponentNode } from './model'
import type { ComponentReference, UsedLayer } from './references'
import type { RepeatedPart } from './repeats'
import { shaderLayer } from './shaders'

/** What each layer of the rest variant is to the component, gathered before its tree is built. */
export interface TreeLabels {
  parts: Map<StateElement, string>
  classes: Map<StateElement, string>
  /** The text prop each bound text layer draws, by layer. */
  texts: Map<StateElement, string>
  /** Layers that use another component or an icon in place of drawing themselves. */
  used: Map<StateElement, UsedLayer>
  /** Layers drawn once per value, such as tab triggers and panels. */
  repeated: Map<StateElement, RepeatedPart>
  /** A field's text layer, drawn as its input, and the ones it replaces. */
  input: InputLayers | null
  /** The boolean prop that shows each bound layer. */
  shownBy: Map<StateElement, string>
  /** The slot prop each slot frame shows. */
  slotOf: Map<StateElement, string>
  /** The slot prop drawn in place of each instance an instance-swap property shows. */
  swapOf: Map<StateElement, string>
  /** The shader each layer fills with. */
  shaders: Map<StateElement, ShaderPreset>
  /** The layer of the rest variant each element draws. */
  layerOf: (element: StateElement) => string | undefined
  /** A trigger frame that renders as a button itself, holding no button to take focus. */
  focusable?: StateElement | null
}

/** What a repeated part adds to its element: the value it stands for, and a disabled trigger. */
function repeatedFields(
  repeated: RepeatedPart | undefined
): Pick<ComponentElement, 'value' | 'disabled'> {
  const fields: Pick<ComponentElement, 'value' | 'disabled'> = {}
  if (repeated?.value !== undefined) fields.value = repeated.value
  if (repeated?.disabled) fields.disabled = true
  return fields
}

export function componentTree(
  node: StateElement,
  labels: TreeLabels,
  bindings: ComponentBinding[]
): ComponentElement {
  const repeated = labels.repeated.get(node)
  const layerId = labels.layerOf(node)
  const part = repeated?.part ?? labels.parts.get(node) ?? null
  const text = labels.texts.get(node)
  const className = labels.classes.get(node) ?? ''
  return {
    type: 'element',
    part,
    ...repeatedFields(repeated),
    tag: node.tagName,
    className,
    layerId,
    attrs: node.attrs,
    bindings: part === 'root' ? bindings : [],
    shownBy: labels.shownBy.get(node),
    slot: labels.slotOf.get(node),
    swap: labels.swapOf.get(node),
    shader: shaderLayer(node, className, labels.shaders.get(node)),
    ...(labels.focusable === node ? { focusable: true } : {}),
    ...(node.motion && { motion: node.motion }),
    ...(node.lottie !== undefined && { lottie: node.lottie }),
    // A bound text layer draws its prop in place of the design's words and their runs.
    children: text
      ? [{ type: 'textProp', name: text }]
      : node.children.flatMap((child) => contentNode(child, labels))
  }
}

function contentNode(node: StateNode, labels: TreeLabels): ComponentNode[] {
  return node.type === 'text' ? [{ type: 'text', value: node.text }] : childNode(node, labels)
}

function childNode(element: StateElement, labels: TreeLabels): ComponentNode[] {
  const className = labels.classes.get(element) ?? ''
  const layerId = labels.layerOf(element)
  if (labels.input?.element === element) return [{ type: 'input', className, layerId }]
  if (labels.input?.replaced.includes(element)) return []
  const used = labels.used.get(element)
  if (!used) return [componentTree(element, labels, [])]
  if (used.type === 'icon') return [{ ...used, className, layerId }]
  const { swaps, ...reference } = used
  const node: ComponentReference = { ...reference, className, layerId }
  const part = labels.parts.get(element)
  if (part) node.part = part
  if (swaps)
    node.swaps = swaps.map((swap) => ({
      name: swap.name,
      content: swap.content.flatMap((child) => contentNode(child, labels))
    }))
  return [node]
}
