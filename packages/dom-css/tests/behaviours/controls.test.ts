import { describe, expect, test } from 'bun:test'

import { progressComponent, sliderComponent } from '#dom-css-tests/behaviours/fixtures/fields'
import { tabsOfTabSets } from '#dom-css-tests/behaviours/fixtures/groups'
import { menuSet, selectSet } from '#dom-css-tests/behaviours/fixtures/overlays'
import { behaviourControls, booleanOf } from '#dom-css/behaviours/controls'
import { controlRoles } from '#dom-css/behaviours/roles'

import { SceneGraph } from '@open-pencil/scene-graph'
import { emptyBehaviour, withBehaviour } from '@open-pencil/scene-graph/behaviours'

/** A Switch set (State) and a card frame holding an On instance named Wifi. */
function switchCard() {
  const graph = new SceneGraph()
  const pageId = graph.getPages()[0].id
  const set = graph.createNode('COMPONENT_SET', pageId, {
    name: 'Switch',
    componentPropertyDefinitions: [
      {
        id: 'state',
        name: 'State',
        type: 'VARIANT',
        defaultValue: 'Off',
        variantOptions: ['Off', 'On']
      }
    ]
  })
  graph.createNode('COMPONENT', set.id, {
    name: 'State=Off',
    componentPropertyValues: { State: 'Off' }
  })
  const on = graph.createNode('COMPONENT', set.id, {
    name: 'State=On',
    componentPropertyValues: { State: 'On' }
  })
  graph.updateNode(set.id, {
    pluginData: withBehaviour(set, {
      ...emptyBehaviour('switch'),
      booleans: { value: { propertyId: 'state', on: 'On', off: 'Off' } }
    })
  })
  const card = graph.createNode('FRAME', pageId, { name: 'Card' })
  const instance = graph.createInstance(on.id, card.id)
  if (!instance) throw new Error('No instance')
  graph.updateNode(instance.id, { name: 'Wifi' })
  return { graph, card }
}

describe('behaviour controls', () => {
  test('finds the controls below a root by layer path with the values their design shows', () => {
    const { graph, card } = switchCard()
    const controls = behaviourControls(graph, card.id)
    expect([...controls.keys()]).toEqual(['Wifi'])
    const control = controls.get('Wifi')
    expect(control?.kind).toBe('switch')
    expect(control && booleanOf(control, 'value')?.designed).toBe(true)
    expect(control && booleanOf(control, 'open')).toBeUndefined()
  })

  // Figma (desktop 126) keeps a slot inside another slot of a component; in an instance the inner
  // one is part of the outer one's content. Preview runs the instance, so it must still find it.
  test('finds the parts an instance holds inside another part', () => {
    for (const [build, parts] of [
      [sliderComponent, ['range', 'thumb', 'track']],
      [progressComponent, ['indicator', 'track']]
    ] as const) {
      const { graph, set } = build()
      const card = graph.createNode('FRAME', graph.getPages()[0].id, { name: 'Card' })
      const instance = graph.createInstance(set.id, card.id)
      if (!instance) throw new Error('No instance')
      const control = behaviourControls(graph, card.id).get(instance.name)
      expect(Object.keys(control?.parts ?? {}).sort()).toEqual([...parts])
    }
  })

  test('a tab list’s Tab instances are its triggers and items, each with its own value', () => {
    const { graph, set } = tabsOfTabSets()
    const card = graph.createNode('FRAME', graph.getPages()[0].id, { name: 'Card' })
    const instance = graph.createInstance(set.id, card.id)
    if (!instance) throw new Error('No instance')
    const controls = behaviourControls(graph, card.id)
    const tabs = controls.get(instance.name)
    expect(tabs?.triggers).toEqual([
      'Settings/List/Account',
      'Settings/List/Password',
      'Settings/List/Billing'
    ])
    expect(tabs?.items.map((item) => item.kind)).toEqual(['tab', 'tab', 'tab'])
    // Each tab is a control of its own too, copies of instances in the Settings instance as
    // they are, so preview keeps its state.
    expect([...controls.keys()]).toEqual(['Settings', ...(tabs?.triggers ?? [])])
    expect(tabs?.items.map((item) => booleanOf(item, 'value')?.designed)).toEqual([
      true,
      false,
      false
    ])
    expect(tabs?.items.map((item) => item.states?.designedDisabled)).toEqual([false, false, true])

    const roles = controlRoles(controls)
    const billing = roles.get('Settings/List/Billing')
    expect(billing?.type).toBe('trigger')
    expect(billing?.type === 'trigger' && [billing.index, billing.tab?.path]).toEqual([
      2,
      'Settings/List/Billing'
    ])
  })

  test("a select's viewport items are its options, each with the words it reads", () => {
    const { graph, set } = selectSet()
    const open = graph
      .getChildren(set.id)
      .find((each) => each.componentPropertyValues.Open === 'Yes')
    const card = graph.createNode('FRAME', graph.getPages()[0].id, { name: 'Card' })
    const instance = open && graph.createInstance(open.id, card.id)
    if (!instance) throw new Error('No instance')
    const roles = controlRoles(behaviourControls(graph, card.id))
    expect(roles.get(`${instance.name}/Content/Viewport/Banana`)).toMatchObject({
      type: 'option',
      index: 1,
      text: 'Banana'
    })
    // The viewport keeps its part role; only its children are items.
    expect(roles.get(`${instance.name}/Content/Viewport`)?.type).toBe('part')
  })

  test("a menu's label and separators are no options, and its group's items are", () => {
    const { graph, set } = menuSet()
    const open = graph
      .getChildren(set.id)
      .find((each) => each.componentPropertyValues.Open === 'Yes')
    const card = graph.createNode('FRAME', graph.getPages()[0].id, { name: 'Card' })
    const instance = open && graph.createInstance(open.id, card.id)
    if (!instance) throw new Error('No instance')
    const controls = behaviourControls(graph, card.id)
    const content = `${instance.name}/Content`
    expect(controls.get(instance.name)?.options).toEqual([
      { path: `${content}/Group/Profile`, text: 'Profile' },
      { path: `${content}/Group/Billing`, text: 'Billing' },
      { path: `${content}/Log out`, text: 'Log out' }
    ])
    const roles = controlRoles(controls)
    expect(roles.get(`${content}/Label`)).toMatchObject({ type: 'listing', part: 'label' })
    expect(roles.get(`${content}/Separator#1`)).toMatchObject({
      type: 'listing',
      part: 'separator'
    })
    expect(roles.get(`${content}/Group`)).toMatchObject({ type: 'listing', part: 'group' })
    expect(roles.get(`${content}/Group/Billing`)).toMatchObject({ type: 'option', index: 1 })
  })

  test("a select's group is named by its own label", () => {
    const { graph, set } = selectSet({ grouped: true })
    const open = graph
      .getChildren(set.id)
      .find((each) => each.componentPropertyValues.Open === 'Yes')
    const card = graph.createNode('FRAME', graph.getPages()[0].id, { name: 'Card' })
    const instance = open && graph.createInstance(open.id, card.id)
    if (!instance) throw new Error('No instance')
    const roles = controlRoles(behaviourControls(graph, card.id))
    const viewport = `${instance.name}/Content/Viewport`
    expect(roles.get(`${viewport}/Group`)).toMatchObject({
      type: 'listing',
      part: 'group',
      labelledBy: `${viewport}/Group/Label`
    })
    expect(roles.get(`${viewport}/Group/Apple`)).toMatchObject({ type: 'option', index: 0 })
  })

  test('a select without a viewport lists the items of its content', () => {
    const { graph, set } = selectSet({ viewport: false })
    const open = graph
      .getChildren(set.id)
      .find((each) => each.componentPropertyValues.Open === 'Yes')
    const card = graph.createNode('FRAME', graph.getPages()[0].id, { name: 'Card' })
    const instance = open && graph.createInstance(open.id, card.id)
    if (!instance) throw new Error('No instance')
    const roles = controlRoles(behaviourControls(graph, card.id))
    expect(roles.get(`${instance.name}/Content/Apple`)).toMatchObject({
      type: 'option',
      index: 0,
      text: 'Apple'
    })
    expect(roles.get(`${instance.name}/Content`)?.type).toBe('part')
  })

  test('an item reads no words under a hidden layer', () => {
    const { graph, set } = selectSet()
    const open = graph
      .getChildren(set.id)
      .find((each) => each.componentPropertyValues.Open === 'Yes')
    const banana = open && graph.flattenTree(open.id).find(({ node }) => node.name === 'Banana')
    if (!open || !banana) throw new Error('No item')
    const hidden = graph.createNode('FRAME', banana.node.id, { name: 'Hint', visible: false })
    graph.createNode('TEXT', hidden.id, { name: 'Words', text: 'Ripe' })
    // A layer after the hidden one, at its depth, still reads.
    graph.createNode('TEXT', banana.node.id, { name: 'Note', text: 'yellow' })
    const card = graph.createNode('FRAME', graph.getPages()[0].id, { name: 'Card' })
    const instance = graph.createInstance(open.id, card.id)
    if (!instance) throw new Error('No instance')
    const roles = controlRoles(behaviourControls(graph, card.id))
    expect(roles.get(`${instance.name}/Content/Viewport/Banana`)).toMatchObject({
      type: 'option',
      text: 'Banana yellow'
    })
  })

  test('an item drawn as text reads its own words', () => {
    const { graph, set } = selectSet()
    const open = graph
      .getChildren(set.id)
      .find((each) => each.componentPropertyValues.Open === 'Yes')
    const viewport = open && graph.flattenTree(open.id).find(({ node }) => node.name === 'Viewport')
    if (!open || !viewport) throw new Error('No viewport')
    graph.createNode('TEXT', viewport.node.id, { name: 'Cherry', text: 'Cherry' })
    const card = graph.createNode('FRAME', graph.getPages()[0].id, { name: 'Card' })
    const instance = graph.createInstance(open.id, card.id)
    if (!instance) throw new Error('No instance')
    const roles = controlRoles(behaviourControls(graph, card.id))
    expect(roles.get(`${instance.name}/Content/Viewport/Cherry`)).toMatchObject({
      type: 'option',
      text: 'Cherry'
    })
  })

  test('gives a control root its role by layer path', () => {
    const { graph, card } = switchCard()
    const roles = controlRoles(behaviourControls(graph, card.id))
    expect(roles.get('Wifi')?.type).toBe('root')
    expect(roles.size).toBe(1)
  })
})
