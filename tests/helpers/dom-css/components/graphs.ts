import { SceneGraph } from '@open-pencil/scene-graph'
import { emptyBehaviour, withBehaviour, type Behaviour } from '@open-pencil/scene-graph/behaviours'
import type { KeyframeTrack } from '@open-pencil/scene-graph/motion'
import { componentSet, slot, standalone } from '@open-pencil/test-support/component-sets'
import { solid } from '@open-pencil/test-support/paints'

/** A set with a variant per value of one property, drawn by `draw`, and a behaviour. */
function controlSet(
  name: string,
  property: { name: string; values: string[] },
  behaviour: Behaviour,
  draw: (graph: SceneGraph, variantId: string, value: string) => void,
  graph = new SceneGraph()
): SceneGraph {
  return componentSet(
    name,
    { [property.name]: property.values },
    behaviour,
    (graph, variantId, values) => draw(graph, variantId, values[property.name]),
    undefined,
    graph
  ).graph
}

export function switchGraph(graph?: SceneGraph): SceneGraph {
  return controlSet(
    'Switch',
    { name: 'State', values: ['Off', 'On'] },
    {
      ...emptyBehaviour('switch'),
      booleans: { value: { propertyId: 'state', on: 'On', off: 'Off' } },
      parts: { thumb: 'thumb' }
    },
    (graph, variantId, value) => {
      graph.updateNode(variantId, {
        fills: value === 'On' ? [solid(0.3, 0.27, 0.9)] : [solid(0.8, 0.84, 0.88)]
      })
      graph.createNode('FRAME', variantId, {
        name: 'Thumb',
        componentPropertyReferences: slot('thumb'),
        x: value === 'On' ? 20 : 2,
        y: 2,
        width: 18,
        height: 18,
        fills: [solid(1, 1, 1)]
      })
    },
    graph
  )
}

/**
 * A switch whose variants draw a glow that fades out and back over a looping 1 s timeline, on
 * the switch's own timeline, which the component plays with the Motion library.
 */
export function pulsingSwitchGraph(): SceneGraph {
  const graph = switchGraph()
  const linear = { easing: 'LINEAR' as const }
  for (const variant of [...graph.getAllNodes()].filter((node) => node.type === 'COMPONENT')) {
    graph.updateNode(variant.id, {
      timeline: { duration: 1, autoplay: true, loop: true, muted: false }
    })
    graph.createNode('FRAME', variant.id, {
      name: 'Glow',
      x: 0,
      y: 0,
      width: 4,
      height: 4,
      fills: [solid(1, 1, 1)],
      keyframeTracks: {
        opacity: {
          operation: 'SET',
          keyframes: [
            { time: 0, value: { type: 'FLOAT', value: 1 }, easing: linear },
            { time: 0.5, value: { type: 'FLOAT', value: 0 }, easing: linear },
            { time: 1, value: { type: 'FLOAT', value: 1 }, easing: linear }
          ]
        }
      }
    })
  }
  return graph
}

/** A radio group of two radios, each labelled through the radio's text property, the first chosen. */
export function radioGroupGraph(): SceneGraph {
  const graph = controlSet(
    'Radio',
    { name: 'Checked', values: ['Off', 'On'] },
    {
      ...emptyBehaviour('radio'),
      booleans: { value: { propertyId: 'checked', on: 'On', off: 'Off' } }
    },
    (graph, variantId, value) => {
      graph.updateNode(variantId, {
        width: 100,
        height: 20,
        fills: value === 'On' ? [solid(0.3, 0.27, 0.9)] : [solid(0.8, 0.84, 0.88)]
      })
      graph.createNode('TEXT', variantId, {
        name: 'Label',
        text: 'Option',
        componentPropertyReferences: [{ propertyId: 'label', field: 'TEXT' }]
      })
    }
  )
  const radio = [...graph.getAllNodes()].find((node) => node.type === 'COMPONENT_SET')
  if (!radio) throw new Error('Expected the radio set')
  graph.updateNode(radio.id, {
    componentPropertyDefinitions: [
      ...radio.componentPropertyDefinitions,
      { id: 'label', name: 'Label', type: 'TEXT', defaultValue: 'Option' }
    ]
  })
  const variant = (value: string) =>
    graph.getChildren(radio.id).find((child) => child.name === `Checked=${value}`)
  const group = graph.createNode('COMPONENT', graph.getPages()[0].id, { name: 'Plan' })
  const items = graph.createNode('FRAME', group.id, {
    name: 'Items',
    componentPropertyReferences: slot('items'),
    width: 100,
    height: 50
  })
  for (const [index, label] of ['Basic', 'Pro'].entries()) {
    const main = variant(index === 0 ? 'On' : 'Off')
    if (!main) throw new Error('Expected the radio drawn on and off')
    const item = graph.createInstance(main.id, items.id, { name: 'Item', y: index * 25 })
    if (!item) throw new Error('Expected the item placed')
    graph.updateNode(item.id, {
      componentPropertyAssignments: { ...item.componentPropertyAssignments, label }
    })
  }
  graph.updateNode(group.id, {
    pluginData: withBehaviour(group, { ...emptyBehaviour('radioGroup'), parts: { items: 'items' } })
  })
  return graph
}

/** Tabs whose list holds a trigger and whose panels a panel per tab. */
export function tabsGraph(): SceneGraph {
  const graph = new SceneGraph()
  const tabs = graph.createNode('COMPONENT', graph.getPages()[0].id, { name: 'Settings' })
  const list = graph.createNode('FRAME', tabs.id, {
    name: 'List',
    componentPropertyReferences: slot('list'),
    width: 160,
    height: 20
  })
  const panels = graph.createNode('FRAME', tabs.id, {
    name: 'Panels',
    componentPropertyReferences: slot('panels'),
    y: 24,
    width: 160,
    height: 40
  })
  for (const label of ['Account', 'Password']) {
    const trigger = graph.createNode('FRAME', list.id, { name: 'Trigger', width: 70, height: 20 })
    graph.createNode('TEXT', trigger.id, { name: 'Label', text: label })
    const panel = graph.createNode('FRAME', panels.id, { name: 'Panel', width: 160, height: 40 })
    graph.createNode('TEXT', panel.id, { name: 'Body', text: `${label} settings` })
  }
  graph.updateNode(tabs.id, {
    pluginData: withBehaviour(tabs, {
      ...emptyBehaviour('tabs'),
      parts: { list: 'list', panels: 'panels' }
    })
  })
  return graph
}

/** A collapsible set, open in its `Open=Yes` variant, whose trigger and content `draw` draws. */
function collapsibleSet(
  name: string,
  draw: (graph: SceneGraph, variantId: string, value: string) => void,
  graph?: SceneGraph
): SceneGraph {
  return controlSet(
    name,
    { name: 'Open', values: ['No', 'Yes'] },
    {
      ...emptyBehaviour('collapsible'),
      booleans: { open: { propertyId: 'open', on: 'Yes', off: 'No' } },
      parts: { trigger: 'trigger', content: 'content' }
    },
    draw,
    graph
  )
}

/** A collapsible section whose content holds a switch drawn on, with the switch's set beside it. */
export function sectionGraph(): SceneGraph {
  const graph = switchGraph()
  const on = [...graph.getAllNodes()].find((node) => node.name === 'State=On')
  if (!on) throw new Error('Expected the switch drawn on')
  return collapsibleSet(
    'Section',
    (graph, variantId, value) => {
      graph.updateNode(variantId, { width: 120, height: 60 })
      graph.createNode('FRAME', variantId, {
        name: 'Trigger',
        componentPropertyReferences: slot('trigger'),
        width: 120,
        height: 20
      })
      if (value !== 'Yes') return
      const content = graph.createNode('FRAME', variantId, {
        name: 'Content',
        componentPropertyReferences: slot('content'),
        y: 24,
        width: 120,
        height: 30
      })
      graph.createInstance(on.id, content.id, { name: 'Switch' })
    },
    graph
  )
}

export function disclosureGraph(): SceneGraph {
  return collapsibleSet('Disclosure', (graph, variantId, value) => {
    graph.createNode('FRAME', variantId, {
      name: 'Trigger',
      componentPropertyReferences: slot('trigger'),
      width: 40,
      height: 10
    })
    if (value === 'Yes')
      graph.createNode('FRAME', variantId, {
        name: 'Content',
        componentPropertyReferences: slot('content'),
        y: 12,
        width: 40,
        height: 10,
        fills: [solid(0.3, 0.27, 0.9)]
      })
  })
}

/** A slider at 60 of 0 to 100 in steps of 5. */
export function sliderGraph(): SceneGraph {
  return standalone(
    'Volume',
    {
      ...emptyBehaviour('slider'),
      parts: { track: 'track-slot', range: 'range-slot', thumb: 'thumb-slot' },
      numbers: { value: { min: 0, max: 100, step: 5, default: 60 } }
    },
    (graph, { id }) => {
      const track = graph.createNode('FRAME', id, {
        name: 'Track',
        componentPropertyReferences: slot('track-slot'),
        y: 8,
        width: 200,
        height: 4,
        fills: [solid(0.8, 0.84, 0.88)]
      })
      graph.createNode('FRAME', track.id, {
        name: 'Range',
        componentPropertyReferences: slot('range-slot'),
        width: 120,
        height: 4,
        fills: [solid(0.31, 0.27, 0.9)]
      })
      graph.createNode('FRAME', id, {
        name: 'Thumb',
        componentPropertyReferences: slot('thumb-slot'),
        x: 110,
        width: 20,
        height: 20,
        fills: [solid(1, 1, 1)]
      })
    },
    { width: 200, height: 20 }
  ).graph
}

/** A number field at 9 of 1 to 10, between its steppers. */
export function numberFieldGraph(): SceneGraph {
  const { graph } = standalone(
    'Quantity',
    {
      ...emptyBehaviour('numberField'),
      texts: { text: { propertyId: 'count' } },
      parts: { decrement: 'decrement-slot', increment: 'increment-slot' },
      numbers: { value: { min: 1, max: 10, step: 1, default: 9 } }
    },
    (graph, { id }) => {
      graph.updateNode(id, {
        layoutMode: 'HORIZONTAL',
        primaryAxisSizing: 'HUG',
        counterAxisSizing: 'HUG',
        itemSpacing: 8
      })
      const stepper = (name: string, property: string) =>
        graph.createNode('FRAME', id, {
          name,
          componentPropertyReferences: slot(property),
          width: 24,
          height: 24,
          fills: [solid(0.8, 0.84, 0.88)]
        })
      stepper('Decrement', 'decrement-slot')
      graph.createNode('TEXT', id, {
        name: 'Count',
        text: '9',
        textAutoResize: 'WIDTH_AND_HEIGHT',
        width: 16,
        height: 20,
        componentPropertyReferences: [{ propertyId: 'count', field: 'TEXT' }]
      })
      stepper('Increment', 'increment-slot')
    },
    { width: 100, height: 24 }
  )
  const component = graph.getChildren(graph.getPages()[0].id)[0]
  if (component)
    graph.updateNode(component.id, {
      componentPropertyDefinitions: [
        { id: 'count', name: 'Count', type: 'TEXT', defaultValue: '9' }
      ]
    })
  return graph
}

/** A text field drawn white while empty and grey once filled, its placeholder `Email`. */
export function textFieldGraph(): SceneGraph {
  const graph = controlSet(
    'Email',
    { name: 'Filled', values: ['No', 'Yes'] },
    {
      ...emptyBehaviour('textField'),
      texts: { value: { propertyId: 'email' } },
      booleans: { filled: { propertyId: 'filled', on: 'Yes', off: 'No' } }
    },
    (graph, variantId, value) => {
      graph.updateNode(variantId, {
        width: 200,
        height: 32,
        fills: value === 'Yes' ? [solid(0.95, 0.96, 0.97)] : [solid(1, 1, 1)]
      })
      graph.createNode('TEXT', variantId, {
        name: 'Value',
        text: value === 'Yes' ? 'ada@example.com' : 'Email',
        componentPropertyReferences: [{ propertyId: 'email', field: 'TEXT' }]
      })
    }
  )
  const set = graph.getChildren(graph.getPages()[0].id)[0]
  if (set)
    graph.updateNode(set.id, {
      componentPropertyDefinitions: [
        ...set.componentPropertyDefinitions,
        { id: 'email', name: 'Email', type: 'TEXT', defaultValue: 'Email' }
      ]
    })
  return graph
}

/**
 * A frame seen in perspective that plays once, whose card turns in space and whose tag, turned at
 * rest, turns and stretches: what the Motion library plays as one transform.
 */
export function turningMotionGraph(): { graph: SceneGraph; frameId: string } {
  const graph = new SceneGraph()
  const to = (from: number, value: number, operation: KeyframeTrack['operation']) => ({
    operation,
    keyframes: [from, value].map((each, index) => ({
      time: index * 0.5,
      value: { type: 'FLOAT' as const, value: each },
      easing: { easing: 'LINEAR' as const }
    }))
  })
  const frame = graph.createNode('FRAME', graph.getPages()[0].id, {
    name: 'Scene',
    width: 400,
    height: 200,
    timeline: { duration: 0.6, autoplay: true, loop: false, muted: false },
    scene3d: { perspective: 500, perspectiveOrigin: null, preserve3d: false, visible: true }
  })
  graph.createNode('RECTANGLE', frame.id, {
    name: 'Card',
    x: 40,
    y: 50,
    width: 120,
    height: 90,
    fills: [solid(0, 0.3, 1)],
    keyframeTracks: {
      'motion/rotationY': to(0, 55, 'SET'),
      'motion/rotationX': to(0, -20, 'SET'),
      'motion/translationZ': to(0, 40, 'SET')
    }
  })
  graph.createNode('RECTANGLE', frame.id, {
    name: 'Tag',
    x: 260,
    y: 70,
    width: 80,
    height: 40,
    rotation: 20,
    fills: [solid(1, 0, 0)],
    keyframeTracks: {
      'motion/rotation': to(0, -50, 'OFFSET'),
      'motion/scaleX': to(1, 1.5, 'SCALE'),
      'motion/translationY': to(0, 15, 'OFFSET')
    }
  })
  return { graph, frameId: frame.id }
}

/**
 * A 2 s looping frame whose star turns from red to blue, whose line draws itself on by a trim,
 * and whose title comes in word by word by a text stagger: what a layer's component plays with
 * the Motion library beyond moves and fades.
 */
export function drawnMotionGraph(): { graph: SceneGraph; frameId: string } {
  const graph = new SceneGraph()
  const linear = { easing: 'LINEAR' as const }
  const color = (r: number, g: number, b: number) => ({
    type: 'COLOR' as const,
    value: { r, g, b, a: 1 }
  })
  const float = (value: number) => ({ type: 'FLOAT' as const, value })
  const frame = graph.createNode('FRAME', graph.getPages()[0].id, {
    name: 'Hero',
    width: 400,
    height: 200
  })
  graph.createNode('STAR', frame.id, {
    name: 'Star',
    width: 80,
    height: 80,
    fills: [solid(1, 0, 0)],
    keyframeTracks: {
      'fills/0/color': {
        operation: 'SET',
        keyframes: [
          { time: 0, value: color(1, 0, 0), easing: linear },
          { time: 2, value: color(0, 0, 1), easing: linear }
        ]
      }
    }
  })
  graph.createNode('LINE', frame.id, {
    name: 'Rule',
    x: 100,
    y: 40,
    width: 120,
    height: 0,
    strokes: [{ ...[solid(0, 0, 0)][0], weight: 3, align: 'CENTER' }],
    keyframeTracks: {
      'motion/trimEnd': {
        operation: 'SET',
        keyframes: [
          { time: 0, value: float(0), easing: linear },
          { time: 2, value: float(1), easing: linear }
        ]
      }
    }
  })
  graph.createNode('TEXT', frame.id, {
    name: 'Title',
    y: 100,
    text: 'Hi there',
    width: 200,
    height: 30,
    motionPresets: [
      {
        kind: 'text_stagger',
        offset: 0,
        settings: {
          textDelayGrouping: 'WORD',
          opacityEnabled: true,
          duration: 1,
          easing: linear
        }
      }
    ]
  })
  return { graph, frameId: frame.id }
}

/** The overlays a generated component opens content for. */
export type OverlayKind = 'popover' | 'tooltip' | 'hoverCard' | 'dropdownMenu' | 'select' | 'dialog'

/**
 * An overlay of `kind` whose trigger draws its words alone, and whose content, drawn only in its
 * Open variant, lists two fruits. The trigger reads the first fruit too, so its content is not
 * told apart by its words; a select's trigger shows its value's text property instead.
 */
export function overlayGraph(kind: OverlayKind): SceneGraph {
  const graph = controlSet(
    'Overlay',
    { name: 'Open', values: ['No', 'Yes'] },
    {
      ...emptyBehaviour(kind),
      booleans: { open: { propertyId: 'open', on: 'Yes', off: 'No' } },
      texts: kind === 'select' ? { value: { propertyId: 'label' } } : {},
      parts: { trigger: 'trigger', content: 'content' }
    },
    (graph, variantId, value) => {
      graph.updateNode(variantId, { width: 80, height: 24 })
      const trigger = graph.createNode('FRAME', variantId, {
        name: 'Trigger',
        componentPropertyReferences: slot('trigger'),
        width: 80,
        height: 24
      })
      graph.createNode('TEXT', trigger.id, {
        name: 'Words',
        text: kind === 'select' ? 'Fruit' : 'Apple',
        ...(kind === 'select'
          ? { componentPropertyReferences: [{ propertyId: 'label', field: 'TEXT' as const }] }
          : {})
      })
      if (value !== 'Yes') return
      const content = graph.createNode('FRAME', variantId, {
        name: 'Content',
        componentPropertyReferences: slot('content'),
        y: 28,
        width: 120,
        height: 48,
        layoutMode: 'VERTICAL',
        fills: [solid(1, 1, 1)]
      })
      for (const fruit of ['Apple', 'Banana']) {
        const item = graph.createNode('FRAME', content.id, { name: fruit, width: 120, height: 24 })
        graph.createNode('TEXT', item.id, { name: 'Words', text: fruit })
      }
    }
  )
  if (kind !== 'select') return graph
  const set = [...graph.getAllNodes()].find((node) => node.type === 'COMPONENT_SET')
  if (set)
    graph.updateNode(set.id, {
      componentPropertyDefinitions: [
        ...set.componentPropertyDefinitions,
        { id: 'label', name: 'Label', type: 'TEXT', defaultValue: 'Fruit' }
      ]
    })
  return graph
}
