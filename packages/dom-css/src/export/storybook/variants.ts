import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { readBehaviour } from '@open-pencil/scene-graph/behaviours'

import { componentModel, type ComponentModel } from '../components/model'
import { valueArg } from '../components/react/signature'
import type { StorybookFramework } from './module'

/** An interaction state a pointer or the keyboard puts a control in, which no prop sets. */
export type PointerState = 'hover' | 'pressed' | 'focus'

/**
 * What a story passes the component generated from a set to draw one of the set's variants:
 * its args, and the interaction state it is in, which a pointer or the keyboard puts it in.
 */
export interface VariantStory {
  variantId: string
  args: Record<string, string | boolean>
  state: PointerState | null
}

const POINTER_STATES: readonly PointerState[] = ['hover', 'pressed', 'focus']

/** The arg a framework's stories set the component's value with, as their stories name it. */
function modelArg(framework: StorybookFramework, component: ComponentModel): string | null {
  if (framework === 'react') return valueArg(component.kind, component.model).valueArg
  return framework === 'vue' ? component.model : null
}

/**
 * The story for each variant of a set whose generated component can draw it: its variant props,
 * its boolean value and flags, and its interaction state. A field drawn with text the variant
 * shows rather than a prop sets is left out, as no arg draws it. Null when the export generates
 * no component for the set.
 */
export function variantStories(
  graph: SceneGraph,
  set: SceneNode,
  framework: StorybookFramework
): VariantStory[] | null {
  const component = componentModel(graph, set)
  if (!component || set.type !== 'COMPONENT_SET') return null
  const interaction = readBehaviour(set)?.states
  const model = modelArg(framework, component)
  const { booleans, states, filled } = component.args
  const stories: VariantStory[] = []
  for (const variant of graph.getChildren(set.id)) {
    const values = variant.componentPropertyValues
    if (filled && values[filled.property] === filled.on) continue
    const args: VariantStory['args'] = {}
    for (const prop of component.props) args[prop.name] = values[prop.property] ?? prop.default
    for (const [property, arg] of booleans) {
      const name = arg.name === component.model ? model : arg.name
      if (name) args[name] = values[property] === arg.on
    }
    let state: PointerState | null = null
    const value = states ? values[states.property] : undefined
    if (states && value !== undefined && value !== states.rest) {
      if (value === states.disabled) args.disabled = true
      else if (value === states.invalid) args.invalid = true
      else state = POINTER_STATES.find((each) => interaction?.[each] === value) ?? null
    }
    stories.push({ variantId: variant.id, args, state })
  }
  return stories
}
