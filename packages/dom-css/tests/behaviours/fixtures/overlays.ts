import { SceneGraph } from '@open-pencil/scene-graph'
import { emptyBehaviour, type BehaviourKind } from '@open-pencil/scene-graph/behaviours'

import { COLORS, componentSet, slot, withTextProperty } from './sets'

/** Where an overlay's content is drawn beside its trigger: below it, or above it. */
type Side = 'below' | 'above'

/** A button the overlays' triggers hold, as the shadcn/ui kit's do. */
function triggerButtonSet(graph: SceneGraph) {
  return componentSet(
    'Button',
    { Interaction: ['Default'] },
    emptyBehaviour('button'),
    (graph, variant) => {
      graph.updateNode(variant, { width: 80, height: 24, fills: COLORS.off })
      graph.createNode('TEXT', variant, { name: 'Label', text: 'Open', x: 8, y: 4 })
    },
    undefined,
    graph
  )
}

/**
 * An overlay as the shadcn/ui kit draws one: a root as big as its trigger, a trigger holding a
 * button, and the content 8px beside it, lined up with its start, in a frame that only places
 * it, drawn in every variant and shown only while open.
 */
function overlaySet(kind: BehaviourKind, name: string, side: Side) {
  const graph = new SceneGraph()
  const button = triggerButtonSet(graph)
  const [rest] = graph.getChildren(button.set.id)
  if (!rest) throw new Error('Expected the button drawn')
  return componentSet(
    name,
    { Open: ['No', 'Yes'] },
    {
      ...emptyBehaviour(kind),
      booleans: { open: { propertyId: 'open', on: 'Yes', off: 'No' } },
      parts: { trigger: 'trigger-slot', content: 'content-slot' }
    },
    (graph, variant, { Open }) => {
      graph.updateNode(variant, { width: 80, height: 24 })
      const trigger = graph.createNode('FRAME', variant, {
        name: 'Trigger',
        componentPropertyReferences: slot('trigger-slot'),
        width: 80,
        height: 24
      })
      graph.createInstance(rest.id, trigger.id, { name: 'Button' })
      const place = graph.createNode('FRAME', variant, {
        name: 'Place',
        y: side === 'below' ? 32 : -68,
        width: 160,
        height: 60
      })
      const content = graph.createNode('FRAME', place.id, {
        name: 'Content',
        componentPropertyReferences: slot('content-slot'),
        width: 160,
        height: 60,
        fills: COLORS.white,
        visible: Open === 'Yes'
      })
      graph.createNode('TEXT', content.id, { name: 'Body', text: 'Details', x: 8, y: 8 })
    },
    undefined,
    graph
  )
}

/** A popover whose content opens below its trigger. */
export const popoverSet = () => overlaySet('popover', 'Popover', 'below')

/** A tooltip whose content opens above its trigger. */
export const tooltipSet = () => overlaySet('tooltip', 'Tooltip', 'above')

/** A dialog, its content drawn below its trigger, which the app places in code. */
export const dialogSet = () => overlaySet('dialog', 'Dialog', 'below')

/**
 * A select whose trigger shows its value's text property in a label, and whose content lists
 * its options below it while open.
 */
export function selectSet() {
  const fixture = componentSet(
    'Select',
    { Open: ['No', 'Yes'] },
    {
      ...emptyBehaviour('select'),
      booleans: { open: { propertyId: 'open', on: 'Yes', off: 'No' } },
      texts: { value: { propertyId: 'value' } },
      parts: { trigger: 'trigger-slot', content: 'content-slot' }
    },
    (graph, variant, { Open }) => {
      graph.updateNode(variant, { width: 120, height: 24 })
      const trigger = graph.createNode('FRAME', variant, {
        name: 'Trigger',
        componentPropertyReferences: slot('trigger-slot'),
        width: 120,
        height: 24,
        fills: COLORS.white
      })
      graph.createNode('TEXT', trigger.id, {
        name: 'Value',
        text: 'Pick a fruit',
        x: 8,
        y: 4,
        componentPropertyReferences: [{ propertyId: 'value', field: 'TEXT' }]
      })
      if (Open !== 'Yes') return
      const content = graph.createNode('FRAME', variant, {
        name: 'Content',
        componentPropertyReferences: slot('content-slot'),
        y: 28,
        width: 120,
        height: 48,
        fills: COLORS.white
      })
      for (const [index, fruit] of ['Apple', 'Banana'].entries())
        graph.createNode('TEXT', content.id, { name: fruit, text: fruit, x: 8, y: 4 + index * 24 })
    }
  )
  return withTextProperty(fixture.graph, fixture.set, {
    id: 'value',
    name: 'Value',
    defaultValue: 'Pick a fruit'
  })
}
