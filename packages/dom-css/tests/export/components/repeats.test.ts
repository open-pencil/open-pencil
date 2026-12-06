import { describe, expect, test } from 'bun:test'

import { COLORS, componentSet, slot } from '#dom-css-tests/behaviours/fixtures/sets'
import type { StateElement } from '#dom-css/behaviours/states/types'
import { activeTriggers, type RepeatedPart } from '#dom-css/export/components/repeats'
import { exportStorybook } from '#dom-css/index'
import { SHADOW_CARRIER_ATTRIBUTE, SHADOW_CARRIER_KIND } from '#dom-css/shadow-carrier'
import type { DesignStyleDeclaration } from '#dom-css/types'

import type { Effect } from '@open-pencil/scene-graph'
import { emptyBehaviour } from '@open-pencil/scene-graph/behaviours'
import { cssRules, fileText } from '@open-pencil/test-support/dom-css'

function layer(
  name: string,
  base: DesignStyleDeclaration,
  children: StateElement[] = []
): StateElement {
  return {
    type: 'element',
    key: name,
    kind: undefined,
    name,
    tagName: 'div',
    attrs: {},
    base,
    rules: [],
    children
  }
}

/** A trigger with an icon and a label in `order`. */
function trigger(
  background: string,
  [icon, label, weight]: [string, string, string],
  order: 'icon first' | 'label first'
) {
  const layers = [
    layer('Icon', { color: icon }),
    layer('Label', { color: label, 'font-weight': weight })
  ]
  return layer(
    'Trigger',
    { 'background-color': background },
    order === 'icon first' ? layers : layers.reverse()
  )
}

function shadowCarrier(name: string, style: DesignStyleDeclaration): StateElement {
  return { ...layer(name, style), attrs: { [SHADOW_CARRIER_ATTRIBUTE]: SHADOW_CARRIER_KIND } }
}

function withShadow(trigger: StateElement, name: string, shadow: string): StateElement {
  const carrier = shadowCarrier(name, { 'box-shadow': shadow })
  return { ...trigger, children: [carrier, ...trigger.children] }
}

function triggers(...elements: StateElement[]): Map<StateElement, RepeatedPart> {
  return new Map(
    elements.map((element, index) => [element, { part: 'trigger', value: String(index) }])
  )
}

const active = (element: StateElement | undefined, on: StateElement) =>
  element?.rules.find((rule) => rule.on === on && rule.conditions.at(0)?.type === 'state')?.style

const child = (element: StateElement, name: string) =>
  element.children.find(
    (item): item is StateElement => item.type === 'element' && item.name === name
  )

describe('tab triggers', () => {
  test('take the first trigger’s look while active, from their own rest and layer by name', () => {
    const chosen = trigger('#111', ['#999', '#fff', '400'], 'icon first')
    const plain = trigger('#eee', ['#555', '#333', '400'], 'icon first')
    // Drawn apart from the others, in bold with its layers in another order.
    const apart = trigger('#eee', ['#555', '#333', '700'], 'label first')
    activeTriggers(triggers(chosen, plain, apart))

    expect(chosen.base).toEqual({ 'background-color': '#eee' })
    expect(child(chosen, 'Label')?.base).toEqual({ color: '#333', 'font-weight': '400' })
    for (const each of [chosen, plain]) {
      expect(active(each, each)).toEqual({ 'background-color': '#111' })
      expect(active(child(each, 'Icon'), each)).toEqual({ color: '#999' })
      expect(active(child(each, 'Label'), each)).toEqual({ color: '#fff' })
    }
    expect(active(child(apart, 'Icon'), apart)).toEqual({ color: '#999' })
    expect(active(child(apart, 'Label'), apart)).toEqual({ color: '#fff', 'font-weight': '400' })
    // At rest it keeps its own look.
    expect(child(apart, 'Label')?.base).toEqual({ color: '#333', 'font-weight': '700' })
  })

  test('take the first trigger’s blended shadow while active, carrier by carrier', () => {
    const look = ['#999', '#fff', '400'] as [string, string, string]
    const chosen = withShadow(trigger('#111', look, 'icon first'), 'Account shadow', '0 2px red')
    const plain = withShadow(trigger('#eee', look, 'icon first'), 'Password shadow', '0 8px red')
    activeTriggers(triggers(chosen, plain))

    expect(child(chosen, 'Account shadow')?.base).toEqual({ 'box-shadow': '0 8px red' })
    expect(active(child(chosen, 'Account shadow'), chosen)).toEqual({ 'box-shadow': '0 2px red' })
    expect(active(child(plain, 'Password shadow'), plain)).toEqual({ 'box-shadow': '0 2px red' })
  })
})

function dropShadow(blendMode: 'MULTIPLY' | 'NORMAL', y: number): Effect {
  return {
    type: 'DROP_SHADOW',
    radius: 4,
    spread: 0,
    offset: { x: 0, y },
    color: { r: 0, g: 0, b: 0, a: 0.3 },
    visible: true,
    blendMode
  }
}

interface TabDrawing {
  effects: Effect[]
  border?: number
  hoverBorder?: number
}

const border = (weight: number | undefined) =>
  weight ? COLORS.off.map((paint) => ({ ...paint, weight, align: 'INSIDE' as const })) : []

/** Tabs drawn at rest and hovered, with Account chosen and Password not. */
function hoveredTabs(account: TabDrawing, password: TabDrawing) {
  const behaviour = {
    ...emptyBehaviour('tabs'),
    parts: { list: 'list-slot', panels: 'panels-slot' },
    states: { propertyId: 'state', rest: 'Default', hover: 'Hover' }
  }
  return componentSet(
    'Settings',
    { State: ['Default', 'Hover'] },
    behaviour,
    (graph, id, values) => {
      graph.updateNode(id, { width: 200, height: 120 })
      const list = graph.createNode('FRAME', id, {
        name: 'List',
        componentPropertyReferences: slot('list-slot'),
        width: 200,
        height: 24
      })
      const panels = graph.createNode('FRAME', id, {
        name: 'Panels',
        componentPropertyReferences: slot('panels-slot'),
        y: 30,
        width: 200,
        height: 80
      })
      const tabs = [
        ['Account', account],
        ['Password', password]
      ] as const
      for (const [index, [label, tab]] of tabs.entries()) {
        const weight = values.State === 'Hover' ? (tab.hoverBorder ?? tab.border) : tab.border
        const trigger = graph.createNode('FRAME', list.id, {
          name: 'Trigger',
          x: index * 90,
          width: 80,
          height: 24,
          fills: index === 0 ? COLORS.on : COLORS.off,
          strokes: border(weight),
          effects: tab.effects
        })
        graph.createNode('TEXT', trigger.id, { name: 'Label', text: label })
        const panel = graph.createNode('FRAME', panels.id, {
          name: 'Panel',
          width: 200,
          height: 80,
          visible: index === 0
        })
        graph.createNode('TEXT', panel.id, { name: 'Body', text: `${label} settings` })
      }
    }
  )
}

async function tabStylesWithShadows(account: TabDrawing, password: TabDrawing) {
  const { graph } = hoveredTabs(account, password)
  const files = await exportStorybook(graph, { framework: 'react' })
  const css = cssRules(fileText(files, 'Settings.module.css'))
  const trigger = (index: number) => (index === 0 ? 'settings__trigger' : 'settings__trigger-2')
  return {
    source: fileText(files, 'Settings.tsx'),
    rest: (name: string) => css.get(`.settings .${name}`),
    hovered: (name: string) => css.get(`.settings:hover:not([data-disabled]) .${name}`),
    active: (index: number, name = trigger(index)) =>
      css.get(
        name === trigger(index)
          ? `.settings .${name}[data-state="active"]`
          : `.settings .${trigger(index)}[data-state="active"] .${name}`
      )
  }
}

const SHADOW_Y2 = '0px 2px 3.44px 0px rgba(0, 0, 0, 0.3)'
const SHADOW_Y8 = '0px 8px 3.44px 0px rgba(0, 0, 0, 0.3)'
const CARRIERS = ['settings__trigger-shadow', 'settings__trigger-shadow-2'] as const

const insets = (width: string) => ({ top: width, right: width, bottom: width, left: width })

describe('tab triggers with blended shadows', () => {
  test('a plain shadow stays on the trigger and shows while it is active', async () => {
    const tabs = await tabStylesWithShadows({ effects: [dropShadow('NORMAL', 2)] }, { effects: [] })
    expect(tabs.source).not.toContain('data-open-pencil-shadow')
    for (const index of [0, 1]) {
      expect(tabs.active(index)).toMatchObject({ 'box-shadow': SHADOW_Y2 })
    }
  })

  test('carriers every trigger draws alike switch to the chosen shadow while active', async () => {
    const tabs = await tabStylesWithShadows(
      { effects: [dropShadow('MULTIPLY', 2)], border: 4 },
      { effects: [dropShadow('MULTIPLY', 8)], border: 4 }
    )
    for (const [index, carrier] of CARRIERS.entries()) {
      expect(tabs.rest(carrier)).toMatchObject({ ...insets('-4px'), 'box-shadow': SHADOW_Y8 })
      expect(tabs.active(index, carrier)).toEqual({ 'box-shadow': SHADOW_Y2 })
    }
  })

  test('carriers follow a border every trigger draws alike when hovered', async () => {
    const tabs = await tabStylesWithShadows(
      { effects: [dropShadow('MULTIPLY', 2)], border: 4, hoverBorder: 6 },
      { effects: [dropShadow('MULTIPLY', 2)], border: 4, hoverBorder: 6 }
    )
    for (const carrier of CARRIERS) {
      expect(tabs.rest(carrier)).toMatchObject(insets('-4px'))
      expect(tabs.hovered(carrier)).toMatchObject(insets('-6px'))
    }
  })

  test('triggers drawing different numbers of carriers all keep plain shadows', async () => {
    const tabs = await tabStylesWithShadows(
      { effects: [dropShadow('MULTIPLY', 2), dropShadow('MULTIPLY', 8)] },
      { effects: [dropShadow('MULTIPLY', 8)] }
    )
    expect(tabs.source).not.toContain('data-open-pencil-shadow')
    expect(tabs.rest('settings__trigger')).toMatchObject({ 'box-shadow': SHADOW_Y8 })
    for (const index of [0, 1]) {
      expect(tabs.active(index)).toMatchObject({ 'box-shadow': `${SHADOW_Y2}, ${SHADOW_Y8}` })
    }
  })

  test('a blended shadow only the chosen tab draws stays plain on every trigger', async () => {
    const tabs = await tabStylesWithShadows(
      { effects: [dropShadow('MULTIPLY', 2)] },
      { effects: [] }
    )
    expect(tabs.source).not.toContain('data-open-pencil-shadow')
    for (const index of [0, 1]) {
      expect(tabs.active(index)).toMatchObject({ 'box-shadow': SHADOW_Y2 })
    }
  })

  test('triggers whose borders differ when hovered keep plain shadows', async () => {
    const tabs = await tabStylesWithShadows(
      { effects: [dropShadow('MULTIPLY', 2)], border: 4, hoverBorder: 6 },
      { effects: [dropShadow('MULTIPLY', 2)], border: 4 }
    )
    expect(tabs.source).not.toContain('data-open-pencil-shadow')
    for (const trigger of ['settings__trigger', 'settings__trigger-2']) {
      expect(tabs.rest(trigger)).toMatchObject({ 'box-shadow': SHADOW_Y2 })
    }
  })
})
