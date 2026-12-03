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

/** How an overlay fixture differs from the kit's: more variant properties, and what it draws. */
interface OverlayOptions {
  /** Variant properties beside Open. */
  axes?: Record<string, string[]>
  /** Where the content shows in a variant; `below` by default. */
  side?: (values: Record<string, string>) => Side
  /** The trigger's fills in a variant, which it draws none of by default. */
  triggerFills?: (values: Record<string, string>) => typeof COLORS.on | undefined
  /** Draws words alone in the trigger, rather than a button. */
  plainTrigger?: boolean
  /** Draws a dialog's title and description in its content, as slots of their own. */
  titled?: boolean
}

const TITLED_PARTS = { title: 'title-slot', description: 'description-slot' }

/**
 * An overlay as the shadcn/ui kit draws one: a root as big as its trigger, a trigger holding a
 * button, and the content 8px beside it, lined up with its start, in a frame that only places
 * it, drawn in every variant and shown only while open.
 */
function overlaySet(kind: BehaviourKind, name: string, options: OverlayOptions = {}) {
  const graph = new SceneGraph()
  const button = triggerButtonSet(graph)
  const [rest] = graph.getChildren(button.set.id)
  if (!rest) throw new Error('Expected the button drawn')
  return componentSet(
    name,
    { ...options.axes, Open: ['No', 'Yes'] },
    {
      ...emptyBehaviour(kind),
      booleans: { open: { propertyId: 'open', on: 'Yes', off: 'No' } },
      parts: {
        trigger: 'trigger-slot',
        content: 'content-slot',
        ...(options.titled ? TITLED_PARTS : {})
      }
    },
    (graph, variant, values) => {
      graph.updateNode(variant, { width: 80, height: 24 })
      const trigger = graph.createNode('FRAME', variant, {
        name: 'Trigger',
        componentPropertyReferences: slot('trigger-slot'),
        width: 80,
        height: 24,
        fills: options.triggerFills?.(values) ?? []
      })
      if (options.plainTrigger)
        graph.createNode('TEXT', trigger.id, { name: 'Words', text: 'Open', x: 8, y: 4 })
      else graph.createInstance(rest.id, trigger.id, { name: 'Button' })
      const side = options.side?.(values) ?? 'below'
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
        visible: values.Open === 'Yes'
      })
      if (!options.titled) {
        graph.createNode('TEXT', content.id, { name: 'Body', text: 'Details', x: 8, y: 8 })
        return
      }
      for (const [part, words, y] of [
        ['title', 'Edit profile', 8],
        ['description', 'Save when done.', 32]
      ] as const) {
        const frame = graph.createNode('FRAME', content.id, {
          name: part === 'title' ? 'Title' : 'Description',
          componentPropertyReferences: slot(TITLED_PARTS[part]),
          x: 8,
          y,
          width: 144,
          height: 20
        })
        graph.createNode('TEXT', frame.id, { name: 'Words', text: words })
      }
    },
    undefined,
    graph
  )
}

/** A popover whose content opens below its trigger. */
export const popoverSet = () => overlaySet('popover', 'Popover')

/** A tooltip whose content opens above its trigger. */
export const tooltipSet = () => overlaySet('tooltip', 'Tooltip', { side: () => 'above' })

/** A dialog, its content drawn below its trigger, which the app places in code. */
export const dialogSet = () => overlaySet('dialog', 'Dialog')

/** A dialog whose content draws a title and a description. */
export const titledDialogSet = () => overlaySet('dialog', 'Dialog', { titled: true })

/**
 * A popover whose trigger draws its words alone, and whose open trigger is filled in a colour
 * of each Size.
 */
export const sizedPopoverSet = () =>
  overlaySet('popover', 'Popover', {
    axes: { Size: ['Small', 'Large'] },
    plainTrigger: true,
    triggerFills: ({ Size, Open }) => {
      if (Open !== 'Yes') return undefined
      return Size === 'Large' ? COLORS.error : COLORS.on
    }
  })

/** A popover whose trigger frame, holding a button, is filled while open. */
export const filledTriggerPopoverSet = () =>
  overlaySet('popover', 'Popover', {
    triggerFills: ({ Open }) => (Open === 'Yes' ? COLORS.on : undefined)
  })

/** A popover whose Placement property draws its content below or above its trigger. */
export const placedPopoverSet = () =>
  overlaySet('popover', 'Popover', {
    axes: { Placement: ['Below', 'Above'] },
    side: ({ Placement }) => (Placement === 'Above' ? 'above' : 'below')
  })

/**
 * A popover opened by a boolean property, which also shows its content, as a design may draw
 * the open state without a variant for it.
 */
export function booleanPopoverSet() {
  const fixture = componentSet(
    'Popover',
    { Size: ['Small'] },
    {
      ...emptyBehaviour('popover'),
      booleans: { open: { propertyId: 'open' } },
      parts: { trigger: 'trigger-slot', content: 'content-slot' }
    },
    (graph, variant) => {
      graph.updateNode(variant, { width: 80, height: 24 })
      const trigger = graph.createNode('FRAME', variant, {
        name: 'Trigger',
        componentPropertyReferences: slot('trigger-slot'),
        width: 80,
        height: 24
      })
      graph.createNode('TEXT', trigger.id, { name: 'Words', text: 'Open', x: 8, y: 4 })
      const content = graph.createNode('FRAME', variant, {
        name: 'Content',
        componentPropertyReferences: [
          ...slot('content-slot'),
          { propertyId: 'open', field: 'VISIBLE' as const }
        ],
        y: 32,
        width: 160,
        height: 60,
        fills: COLORS.white,
        visible: false
      })
      graph.createNode('TEXT', content.id, { name: 'Body', text: 'Details', x: 8, y: 8 })
    }
  )
  const { graph, set } = fixture
  graph.updateNode(set.id, {
    componentPropertyDefinitions: [
      ...set.componentPropertyDefinitions,
      { id: 'open', name: 'Open', type: 'BOOLEAN', defaultValue: 'false' }
    ]
  })
  return { graph, set: graph.getNode(set.id) ?? set }
}

/**
 * A select whose trigger shows its value's text property in a label, and whose content's
 * viewport lists its options below it while open. With `relabel`, the open variant draws the label as a layer
 * of another name, as a kit may; without `viewport`, the content lists the options itself.
 */
export function selectSet({ relabel = false, viewport = true } = {}) {
  const fixture = componentSet(
    'Select',
    { Open: ['No', 'Yes'] },
    {
      ...emptyBehaviour('select'),
      booleans: { open: { propertyId: 'open', on: 'Yes', off: 'No' } },
      texts: { value: { propertyId: 'value' } },
      parts: {
        trigger: 'trigger-slot',
        content: 'content-slot',
        ...(viewport ? { viewport: 'viewport-slot' } : {})
      }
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
        name: relabel && Open === 'Yes' ? 'Chosen' : 'Value',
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
      const list = viewport
        ? graph.createNode('FRAME', content.id, {
            name: 'Viewport',
            componentPropertyReferences: slot('viewport-slot'),
            width: 120,
            height: 48
          })
        : content
      for (const [index, fruit] of ['Apple', 'Banana'].entries()) {
        const item = graph.createNode('FRAME', list.id, {
          name: fruit,
          y: index * 24,
          width: 120,
          height: 24
        })
        graph.createNode('TEXT', item.id, { name: 'Words', text: fruit, x: 8, y: 4 })
      }
    }
  )
  return withTextProperty(fixture.graph, fixture.set, {
    id: 'value',
    name: 'Value',
    defaultValue: 'Pick a fruit'
  })
}
