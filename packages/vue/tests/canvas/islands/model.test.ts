import { describe, expect, test } from 'bun:test'

import { resolvePlayState } from '@open-pencil/core'
import {
  controlRoles,
  isShadowCarrier,
  sceneNodeToDesignDocument,
  type DesignElement
} from '@open-pencil/dom-css/export'
import { SceneGraph, type Effect } from '@open-pencil/scene-graph'
import {
  emptyBehaviour,
  layerPath,
  withBehaviour,
  type Behaviour
} from '@open-pencil/scene-graph/behaviours'

import { fieldInputLayers } from '#vue/canvas/islands/controls/fields'
import { dialogOpen } from '#vue/canvas/islands/controls/overlays'
import { islandModel } from '#vue/canvas/islands/model'
import { renderNode } from '#vue/canvas/islands/render'
import { createIslandState, instanceStates } from '#vue/canvas/islands/state'

const slot = (propertyId: string) => [{ propertyId, field: 'SLOT_CONTENT' as const }]

/** A set whose `Axis=Value` variants `draw` builds, if given, with a behaviour. */
function variantSet(
  graph: SceneGraph,
  name: string,
  axis: string,
  values: string[],
  behaviour: Behaviour | null,
  draw?: (variant: string, value: string) => void
) {
  const pageId = graph.getPages()[0].id
  const set = graph.createNode('COMPONENT_SET', pageId, {
    name,
    componentPropertyDefinitions: [
      {
        id: axis.toLowerCase(),
        name: axis,
        type: 'VARIANT',
        defaultValue: values[0] ?? '',
        variantOptions: values
      }
    ]
  })
  const variants = values.map((value) => {
    const variant = graph.createNode('COMPONENT', set.id, {
      name: `${axis}=${value}`,
      componentPropertyValues: { [axis]: value }
    })
    draw?.(variant.id, value)
    return variant
  })
  if (behaviour) graph.updateNode(set.id, { pluginData: withBehaviour(set, behaviour) })
  return variants
}

const overlay = (kind: Behaviour['kind']): Behaviour => ({
  ...emptyBehaviour(kind),
  booleans: { open: { propertyId: 'open', on: 'On', off: 'Off' } },
  parts: { trigger: 'trigger-slot', content: 'content-slot' }
})

/**
 * An overlay of `kind` whose content only its Open variant draws, holding what `fill` draws, and
 * a card with a closed instance of it.
 */
function closedOverlay(
  kind: Behaviour['kind'],
  fill: (graph: SceneGraph, contentId: string) => void,
  graph = new SceneGraph()
) {
  const [closed] = variantSet(
    graph,
    'Overlay',
    'Open',
    ['Off', 'On'],
    overlay(kind),
    (id, open) => {
      const trigger = graph.createNode('FRAME', id, {
        name: 'Trigger',
        componentPropertyReferences: slot('trigger-slot')
      })
      graph.createNode('TEXT', trigger.id, { name: 'Words', text: 'Open' })
      if (open === 'Off') return
      const content = graph.createNode('FRAME', id, {
        name: 'Content',
        componentPropertyReferences: slot('content-slot')
      })
      fill(graph, content.id)
    }
  )
  const card = graph.createNode('FRAME', graph.getPages()[0].id, {
    name: 'Card'
  })
  graph.createInstance(closed.id, card.id, { name: 'Overlay' })
  return { graph, card, closed }
}

/** A switch set, drawn off and on, and its Off variant. */
function switchOff(graph: SceneGraph) {
  const [off] = variantSet(graph, 'Switch', 'State', ['Off', 'On'], {
    ...emptyBehaviour('switch'),
    booleans: { value: { propertyId: 'state', on: 'On', off: 'Off' } }
  })
  return off
}

describe('preview island controls', () => {
  test("a menu's items only its Open variant draws are its options", () => {
    const { graph, card } = closedOverlay('dropdownMenu', (graph, content) => {
      for (const fruit of ['Apple', 'Banana'])
        graph.createNode('TEXT', content, { name: fruit, text: fruit })
    })
    const { controls } = islandModel(graph, card.id)
    const roles = controlRoles(controls)
    expect(roles.get('Overlay/Content/Banana')).toMatchObject({
      type: 'option',
      index: 1
    })
    expect(roles.get('Overlay/Content')).toMatchObject({
      type: 'part',
      part: 'content'
    })
    // It starts closed, as the document draws it.
    expect(createIslandState(controls).get('Overlay')?.booleans.open).toBe(false)
  })

  test('a control only the variant an interaction changed to holds runs, and keeps its state', () => {
    const graph = new SceneGraph()
    const off = switchOff(graph)
    const [rest, settings] = variantSet(
      graph,
      'Panel',
      'View',
      ['Rest', 'Settings'],
      null,
      (id, view) => {
        if (view === 'Settings') graph.createInstance(off.id, id, { name: 'Wifi' })
      }
    )
    const card = graph.createNode('FRAME', graph.getPages()[0].id, { name: 'Card' })
    graph.createInstance(rest.id, card.id, { name: 'Panel' })
    expect(islandModel(graph, card.id).controls.size).toBe(0)

    const shown = new Map([['Panel', { componentId: settings.id }]])
    const { controls } = islandModel(graph, card.id, shown)
    expect(controls.get('Panel/Wifi')?.kind).toBe('switch')
    const state = createIslandState(controls)
    const wifi = state.get('Panel/Wifi')
    if (!wifi) throw new Error('No switch')
    wifi.booleans.value = true
    expect(createIslandState(controls, state).get('Panel/Wifi')?.booleans.value).toBe(true)
    expect(createIslandState(controls).get('Panel/Wifi')?.booleans.value).toBe(false)
    // Another kind of control at the same path starts as it is drawn.
    wifi.kind = 'slider'
    expect(createIslandState(controls, state).get('Panel/Wifi')?.booleans.value).toBe(false)
  })

  test("a control only an overlay's open content holds runs, starting as drawn", () => {
    const graph = new SceneGraph()
    const off = switchOff(graph)
    const { card } = closedOverlay(
      'popover',
      (graph, content) => graph.createInstance(off.id, content, { name: 'Wifi' }),
      graph
    )
    const { controls } = islandModel(graph, card.id)
    expect(controls.get('Overlay/Content/Wifi')?.kind).toBe('switch')
    expect(createIslandState(controls).get('Overlay/Content/Wifi')?.booleans.value).toBe(false)
  })

  test('an overlay only open content holds is found, and starts as drawn there: closed', () => {
    const graph = new SceneGraph()
    const { closed: select } = closedOverlay(
      'select',
      (graph, content) => {
        graph.createNode('TEXT', content, { name: 'Apple', text: 'Apple' })
      },
      graph
    )
    const { card } = closedOverlay(
      'dialog',
      (graph, content) => graph.createInstance(select.id, content, { name: 'Fruit' }),
      graph
    )
    const { controls } = islandModel(graph, card.id)
    const fruit = 'Overlay/Content/Fruit'
    expect(controls.get(fruit)?.options).toEqual([
      { path: `${fruit}/Content/Apple`, text: 'Apple' }
    ])
    expect(createIslandState(controls).get(fruit)?.booleans.open).toBe(false)
  })

  test('a dialog drawn open in a closed popover lays no backdrop until the popover opens', () => {
    const graph = new SceneGraph()
    const { closed } = closedOverlay(
      'dialog',
      (graph, content) => {
        graph.createNode('TEXT', content, { name: 'Words', text: 'Sure?' })
      },
      graph
    )
    const open = graph
      .getChildren(closed.parentId ?? '')
      .find((variant) => variant.id !== closed.id)
    if (!open) throw new Error('No open dialog')
    const { card } = closedOverlay(
      'popover',
      (graph, content) => graph.createInstance(open.id, content, { name: 'Confirm' }),
      graph
    )
    const { controls } = islandModel(graph, card.id)
    const state = createIslandState(controls)
    // It starts as drawn, open, but is not shown while the popover is closed.
    expect(state.get('Overlay/Content/Confirm')?.booleans.open).toBe(true)
    const backdrop = () =>
      dialogOpen(controls.values(), state, {
        graph: resolvePlayState(graph, card.id, instanceStates(controls, state)),
        rootId: card.id
      })
    expect(backdrop()).toBe(false)
    const popover = state.get('Overlay')
    if (!popover) throw new Error('No popover state')
    popover.booleans.open = true
    expect(backdrop()).toBe(true)
  })
})

describe('a field’s input in a preview island', () => {
  const multiply: Effect = {
    type: 'DROP_SHADOW',
    radius: 4,
    spread: 0,
    offset: { x: 0, y: 4 },
    color: { r: 0, g: 0, b: 0, a: 0.5 },
    visible: true,
    blendMode: 'MULTIPLY'
  }

  test('keeps a blended shadow on itself, since an input paints no element it holds', () => {
    const graph = new SceneGraph()
    const [empty] = variantSet(
      graph,
      'Email',
      'Filled',
      ['No', 'Yes'],
      {
        ...emptyBehaviour('textField'),
        texts: { value: { propertyId: 'email' } },
        booleans: { filled: { propertyId: 'filled', on: 'Yes', off: 'No' } }
      },
      (id, value) => {
        const bound = [{ propertyId: 'email', field: 'TEXT' as const }]
        if (value === 'No') {
          graph.createNode('TEXT', id, {
            name: 'Value',
            text: 'Email',
            componentPropertyReferences: bound
          })
          return
        }
        graph.createNode('FRAME', id, {
          name: 'Value',
          width: 100,
          height: 20,
          effects: [multiply]
        })
      }
    )
    const card = graph.createNode('FRAME', graph.getPages()[0].id, { name: 'Card' })
    graph.createInstance(empty?.id ?? '', card.id, { name: 'Field' })
    const { controls } = islandModel(graph, card.id)
    const state = createIslandState(controls)
    const field = state.get('Field')
    if (field) {
      field.texts.value = 'ada@example.com'
    }
    const typed = resolvePlayState(graph, card.id, instanceStates(controls, state))
    const inputs = fieldInputLayers(typed, card.id, controlRoles(controls))
    const [root] = sceneNodeToDesignDocument(typed, card.id, {
      placeRoots: false,
      plainShadowLayers: inputs
    }).children
    const value = root?.type === 'element' ? root.children[0] : undefined
    const input = value?.type === 'element' ? value.children[0] : undefined
    expect(inputs.size).toBe(1)
    expect(input?.type === 'element' && input.inlineStyle?.['box-shadow']).toBeTruthy()
    expect(input?.type === 'element' && input.children.filter(isShadowCarrier)).toEqual([])
  })
})

test('only a layer takes a control’s role, not what it draws inside its own element', () => {
  const graph = new SceneGraph()
  const off = switchOff(graph)
  const card = graph.createNode('FRAME', graph.getPages()[0].id, { name: 'Card' })
  const instance = graph.createInstance(off.id, card.id)
  if (!instance) throw new Error('No instance')
  const { controls } = islandModel(graph, card.id)
  const roles = controlRoles(controls)
  const state = createIslandState(controls)
  const context = { graph, rootId: card.id, controls, roles, state, transitions: new Map() }
  const path = layerPath(graph, card.id, instance.id)
  const drawn: DesignElement = { type: 'element', tagName: 'path', attrs: {}, children: [] }

  expect(roles.get(path)?.type).toBe('root')
  expect(renderNode(context, drawn, path)).toMatchObject({ type: 'path' })
  const layer = { ...drawn, sourceSceneNodeId: instance.id }
  expect(renderNode(context, layer, '')).not.toMatchObject({ type: 'path' })
})
