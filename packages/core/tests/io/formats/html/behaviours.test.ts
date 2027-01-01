import { describe, expect, test } from 'bun:test'

import { readHTMLDocument } from '@open-pencil/core/io/formats/html/import'
import { behaviourControls } from '@open-pencil/dom-css/export'
import { missingBindings, readBehaviour } from '@open-pencil/scene-graph/behaviours'
import { layerNamed } from '@open-pencil/test-support/traversal'

const TRACK = 'display:flex;width:32px;height:18px;padding:2px;border-radius:9px;border:0'
const THUMB = 'display:block;width:14px;height:14px;border-radius:7px;background:#fff'

function switchVariant(state: 'Off' | 'On', mark = 'Switch.Thumb') {
  const look = state === 'On' ? 'justify-content:flex-end;background:#111' : 'background:#ccc'
  return `<button data-op-component="State=${state}" data-op-reka="Switch.Root"
    data-op-behaviour='{"values":{"value":"State"}}' style="${TRACK};${look}">
    <span class="thumb" data-op-reka="${mark}" style="${THUMB}"></span>
  </button>`
}

const DOT = 'display:block;width:16px;height:16px;border-radius:8px;border:1px solid #999'

/** A radio, with its indicator when it is on. */
function radio(checked: 'On' | 'Off', marks: string) {
  const indicator = `<span data-op-reka="RadioGroup.Indicator" style="display:block;width:8px;height:8px;background:#111"></span>`
  return `<button ${marks} data-op-reka="RadioGroup.Item" style="${DOT};padding:4px">${checked === 'On' ? indicator : ''}</button>`
}

const RADIO_BINDING = `data-op-behaviour='{"values":{"value":{"property":"Checked","on":"On","off":"Off"}}}'`

/** A Radio set, and a Radio Group set of `groups`, each a variant's root holding its items. */
function radioGroups(groups: string) {
  return `<div data-op-component-set="Radio">
    ${radio('Off', `data-op-component="Checked=Off" ${RADIO_BINDING}`)}
    ${radio('On', `data-op-component="Checked=On" ${RADIO_BINDING}`)}
  </div>
  <div data-op-component-set="Radio Group">${groups}</div>`
}

/** A Radio Group variant `name` laid out as `layout`, holding a radio that is on and one off. */
function radioGroup(name: string, layout: string) {
  return `<div data-op-component="${name}" data-op-reka="RadioGroup.Root" data-op-behaviour="{}" style="${layout}">
    ${radio('On', 'data-op-instance="Radio" data-op-variant="Checked=On"')}
    ${radio('Off', 'data-op-instance="Radio" data-op-variant="Checked=Off"')}
  </div>`
}

const COLUMN = 'display:flex;flex-direction:column;gap:8px'

const TRIGGER = 'display:block;padding:4px 8px;border:0;background:#eee'

/** A Tabs component whose list holds `triggers`, and a panel under its root for each tab. */
function tabs(triggers: string) {
  return `<div data-op-component="Tabs" data-op-reka="Tabs.Root" data-op-behaviour="{}" style="${COLUMN}">
    <div data-op-reka="Tabs.List" style="display:flex;gap:4px">${triggers}</div>
    <div data-op-reka="Tabs.Content" style="height:40px">Account</div>
    <div data-op-reka="Tabs.Content" data-op-hidden style="height:60px">Password</div>
  </div>`
}

describe('controls a page marks with Reka UI elements', () => {
  test('behave as that control, with their parts as its slots', async () => {
    const { graph } = await readHTMLDocument(
      `<div data-op-component-set="Switch">${switchVariant('Off')}${switchVariant('On')}</div>`,
      { components: true }
    )
    const set = layerNamed(graph, 'Switch')
    const behaviour = readBehaviour(set)
    const state = set.componentPropertyDefinitions.find(({ name }) => name === 'State')
    expect(behaviour).toMatchObject({
      kind: 'switch',
      booleans: { value: { propertyId: state?.id, on: 'On', off: 'Off' } }
    })
    if (!behaviour) throw new Error('No behaviour')
    expect(missingBindings(graph, set, behaviour)).toEqual([])
    // Every variant draws its thumb in the one slot the set defines.
    expect(set.componentPropertyDefinitions.map(({ name }) => name)).toEqual(['State', 'Thumb'])

    // Preview finds the thumb in an instance, as it does for a switch built in the editor.
    const on = graph.getChildren(set.id).find(({ name }) => name === 'State=On')
    if (!on) throw new Error('No State=On')
    const instance = graph.createInstance(on.id, graph.getPages()[0].id)
    if (!instance) throw new Error('No instance')
    const [control] = behaviourControls(graph, instance.id).values()
    expect(control?.kind).toBe('switch')
    expect(Object.keys(control?.parts ?? {})).toEqual(['thumb'])
  })

  test('name each part after the element it is', async () => {
    const { graph } = await readHTMLDocument(
      `<div data-op-component-set="Switch">${switchVariant('Off')}${switchVariant('On')}</div>`,
      { components: true }
    )
    const set = layerNamed(graph, 'Switch')
    const thumbs = graph
      .getChildren(set.id)
      .map((variant) => graph.getChildren(variant.id)[0]?.name)
    expect(thumbs).toEqual(['Thumb', 'Thumb'])
  })

  test('take an accordion item’s header as its header part', async () => {
    const item = (open: 'Off' | 'On') =>
      `<div data-op-component="Open=${open}" data-op-reka="Accordion.Item" data-op-behaviour="{}" style="${COLUMN}">
        <h3 data-op-reka="Accordion.Header" style="display:flex;margin:0">
          <button data-op-reka="Accordion.Trigger" style="flex:1;border:0">Billing</button>
        </h3>
        <div data-op-reka="Accordion.Content" style="height:20px">Monthly</div>
      </div>`
    const { graph } = await readHTMLDocument(
      `<div data-op-component-set="Item">${item('Off')}${item('On')}</div>`,
      { components: true }
    )
    const set = layerNamed(graph, 'Item')
    const behaviour = readBehaviour(set)
    expect(Object.keys(behaviour?.parts ?? {}).sort()).toEqual(['content', 'header', 'trigger'])
    expect(behaviour && missingBindings(graph, set, behaviour)).toEqual([])
  })

  test('refuse a part of another control, or one outside any', async () => {
    const other = `<div data-op-component-set="Switch">${switchVariant('Off', 'Slider.Thumb')}</div>`
    await expect(readHTMLDocument(other, { components: true })).rejects.toThrow(
      '<Slider.Thumb> must be inside a component marked Slider.Root'
    )
    const loose = `<div data-op-component="Box" style="width:10px;height:10px">
      <span data-op-reka="Switch.Thumb" style="${THUMB}"></span></div>`
    await expect(readHTMLDocument(loose, { components: true })).rejects.toThrow(
      '<Switch.Thumb> must be inside a component marked Switch.Root'
    )
  })

  test('refuse variants that bind the control differently', async () => {
    const off = switchVariant('Off')
    const on = switchVariant('On').replace(`'{"values":{"value":"State"}}'`, `'{}'`)
    await expect(
      readHTMLDocument(`<div data-op-component-set="Switch">${off}${on}</div>`, {
        components: true
      })
    ).rejects.toThrow('The variants of Switch mark different controls or bindings')
  })

  test('refuse a set where only some variants mark the control', async () => {
    const off = switchVariant('Off')
    const on = switchVariant('On')
      .replace('data-op-reka="Switch.Root"', '')
      .replace(`data-op-behaviour='{"values":{"value":"State"}}'`, '')
    await expect(
      readHTMLDocument(`<div data-op-component-set="Switch">${off}${on}</div>`, {
        components: true
      })
    ).rejects.toThrow('The variants of Switch mark different controls or bindings')
  })

  test('refuse a part that is a slot already', async () => {
    const slotted = (state: 'Off' | 'On') =>
      switchVariant(state).replace('class="thumb"', 'class="thumb" data-op-slot="Content"')
    await expect(
      readHTMLDocument(
        `<div data-op-component-set="Switch">${slotted('Off')}${slotted('On')}</div>`,
        { components: true }
      )
    ).rejects.toThrow('<thumb> is a slot already')
  })

  test('make a group of instances of a control its items, held as a slot of their own', async () => {
    const { graph } = await readHTMLDocument(radioGroups(radioGroup('Type=Default', COLUMN)), {
      components: true
    })
    const group = layerNamed(graph, 'Radio Group')
    const behaviour = readBehaviour(group)
    expect(behaviour?.kind).toBe('radioGroup')
    if (!behaviour) throw new Error('No behaviour')
    expect(missingBindings(graph, group, behaviour)).toEqual([])
    const [variant] = graph.getChildren(group.id)
    const [items] = graph.getChildren(variant.id)
    expect(items.name).toBe('Items')
    expect(graph.getChildren(items.id).map(({ type }) => type)).toEqual(['INSTANCE', 'INSTANCE'])
    expect(items.itemSpacing).toBe(8)

    // Preview finds the radios as the group's items, each with its own behaviour and parts.
    const instance = graph.createInstance(variant.id, graph.getPages()[0].id)
    if (!instance) throw new Error('No instance')
    const control = [...behaviourControls(graph, instance.id).values()].find(
      ({ kind }) => kind === 'radioGroup'
    )
    expect(control?.items.map(({ kind }) => kind)).toEqual(['radio', 'radio'])
    expect(Object.keys(control?.items[0]?.parts ?? {})).toEqual(['indicator'])
  })

  test("hold each variant's items in a slot of that variant", async () => {
    const { graph } = await readHTMLDocument(
      radioGroups(
        radioGroup('Orientation=Vertical', COLUMN) +
          radioGroup('Orientation=Horizontal', 'display:flex;gap:8px')
      ),
      { components: true }
    )
    const group = layerNamed(graph, 'Radio Group')
    const behaviour = readBehaviour(group)
    if (!behaviour) throw new Error('No behaviour')
    expect(missingBindings(graph, group, behaviour)).toEqual([])
    const layouts = graph
      .getChildren(group.id)
      .map((variant) => graph.getChildren(variant.id)[0]?.layoutMode)
    expect(layouts).toEqual(['VERTICAL', 'HORIZONTAL'])
  })

  test("keep a grid's items in its cells", async () => {
    const { graph } = await readHTMLDocument(
      radioGroups(
        radioGroup('Type=Default', 'display:grid;grid-template-columns:24px 24px;gap:8px')
      ),
      { components: true }
    )
    const [variant] = graph.getChildren(layerNamed(graph, 'Radio Group').id)
    const [items] = graph.getChildren(variant.id)
    expect(items.layoutMode).toBe('GRID')
    expect(items.gridTemplateColumns).toHaveLength(2)
  })

  test('leave a root the page does not opt in with a behaviour without one', async () => {
    const { graph } = await readHTMLDocument(
      `<button data-op-component="Plain" data-op-reka="Switch.Root" style="${TRACK}"><span data-op-reka="Switch.Thumb" style="${THUMB}"></span></button>`,
      { components: true }
    )
    expect(readBehaviour(layerNamed(graph, 'Plain'))).toBeNull()
  })

  test('take variants that bind the control alike however their JSON is written', async () => {
    const off = switchVariant('Off')
    const on = switchVariant('On').replace(
      `'{"values":{"value":"State"}}'`,
      `'{ "values": { "value": "State" } }'`
    )
    const { graph } = await readHTMLDocument(
      `<div data-op-component-set="Switch">${off}${on}</div>`,
      { components: true }
    )
    expect(readBehaviour(layerNamed(graph, 'Switch'))?.kind).toBe('switch')
  })

  test('give an instance of a group the slot its items are held in', async () => {
    const { graph } = await readHTMLDocument(
      radioGroups(radioGroup('Type=Default', COLUMN)) +
        `<div id="page">${radioGroup('Type=Default', COLUMN)
          .replace(
            'data-op-component="Type=Default"',
            'data-op-instance="Radio Group" data-op-variant="Type=Default"'
          )
          .replace(' data-op-behaviour="{}"', '')}</div>`,
      { components: true }
    )
    const [instance] = graph.getChildren(layerNamed(graph, 'page').id)
    expect(instance.type).toBe('INSTANCE')
    const [items] = graph.getChildren(instance.id)
    expect(items.name).toBe('Items')
    expect(graph.getChildren(items.id)).toHaveLength(2)
  })

  test("hold a tab's panels written under its root in a slot of their own, the triggers in their list", async () => {
    const { graph } = await readHTMLDocument(
      tabs(
        ['Account', 'Password']
          .map((tab) => `<button data-op-reka="Tabs.Trigger" style="${TRIGGER}">${tab}</button>`)
          .join('')
      ),
      { components: true }
    )
    const component = layerNamed(graph, 'Tabs')
    const behaviour = readBehaviour(component)
    expect(behaviour?.kind).toBe('tabs')
    if (!behaviour) throw new Error('No behaviour')
    expect(missingBindings(graph, component, behaviour)).toEqual([])
    const [list, panels] = graph.getChildren(component.id)
    expect([list.name, panels.name]).toEqual(['List', 'Panels'])
    expect(graph.getChildren(list.id).map(({ name }) => name)).toEqual(['Trigger', 'Trigger'])
    expect(graph.getChildren(panels.id).map(({ visible }) => visible)).toEqual([true, false])
    // The hidden panel takes no room, as preview shows one panel at a time.
    expect(panels.height).toBe(40)

    // Preview pairs each trigger with its panel.
    const instance = graph.createInstance(component.id, graph.getPages()[0].id)
    if (!instance) throw new Error('No instance')
    const [control] = behaviourControls(graph, instance.id).values()
    expect(control?.triggers).toHaveLength(2)
    expect(control?.panels).toHaveLength(2)
  })

  test('leave an instance of a control outside any group as it is', async () => {
    const { graph } = await readHTMLDocument(
      radioGroups(radioGroup('Type=Default', COLUMN)) +
        `<div id="page">${radio('Off', 'data-op-instance="Radio" data-op-variant="Checked=Off"')}</div>`,
      { components: true }
    )
    const [instance] = graph.getChildren(layerNamed(graph, 'page').id)
    expect(instance.type).toBe('INSTANCE')
  })
})

describe("a menu's listing a page marks", () => {
  test("puts a select's group beside its loose items in the viewport it makes", async () => {
    const item = (words: string) =>
      `<div data-op-reka="Select.Item" style="padding:4px">${words}</div>`
    const { graph } = await readHTMLDocument(
      `<div data-op-component="Fruit" data-op-reka="Select.Root" data-op-behaviour="{}" style="${COLUMN}">
        <button data-op-reka="Select.Trigger" style="${TRIGGER}">Pick</button>
        <div data-op-reka="Select.Content" style="${COLUMN}">
          <div data-op-reka="Select.Group" style="${COLUMN}">${item('Apple')}${item('Banana')}</div>
          ${item('Pear')}
        </div>
      </div>`,
      { components: true }
    )
    const instance = graph.createInstance(layerNamed(graph, 'Fruit').id, graph.getPages()[0].id)
    if (!instance) throw new Error('No instance')
    const [control] = behaviourControls(graph, instance.id).values()
    expect(control?.options.map(({ text }) => text)).toEqual(['Apple', 'Banana', 'Pear'])
    expect(control?.listing.map(({ part }) => part)).toEqual(['group'])
  })

  test("keeps a select's label that is only text, with no box of its own", async () => {
    const { graph } = await readHTMLDocument(
      `<div data-op-component="Fruit" data-op-reka="Select.Root" data-op-behaviour="{}" style="${COLUMN}">
        <button data-op-reka="Select.Trigger" style="${TRIGGER}">Pick</button>
        <div data-op-reka="Select.Content" style="${COLUMN}">
          <span data-op-reka="Select.Label">Fruits</span>
          <div data-op-reka="Select.Item" style="padding:4px">Pear</div>
        </div>
      </div>`,
      { components: true }
    )
    const instance = graph.createInstance(layerNamed(graph, 'Fruit').id, graph.getPages()[0].id)
    if (!instance) throw new Error('No instance')
    const [control] = behaviourControls(graph, instance.id).values()
    expect(control?.options.map(({ text }) => text)).toEqual(['Pear'])
    expect(control?.listing.map(({ part }) => part)).toEqual(['label'])
  })

  test('marks its label, separators, and group, and keeps the group’s items in the group', async () => {
    const item = (words: string) =>
      `<div data-op-reka="DropdownMenu.Item" style="padding:4px">${words}</div>`
    const separator = `<div data-op-reka="DropdownMenu.Separator" style="height:1px;background:#ddd"></div>`
    const { graph } = await readHTMLDocument(
      `<div data-op-component="Menu" data-op-reka="DropdownMenu.Root" data-op-behaviour="{}" style="${COLUMN}">
        <button data-op-reka="DropdownMenu.Trigger" style="${TRIGGER}">Open</button>
        <div data-op-reka="DropdownMenu.Content" style="${COLUMN}">
          <div data-op-reka="DropdownMenu.Label" style="padding:4px;font-weight:600">My Account</div>
          ${separator}
          <div data-op-reka="DropdownMenu.Group" style="${COLUMN}">${item('Profile')}${item('Billing')}</div>
          ${separator}
          ${item('Log out')}
        </div>
      </div>`,
      { components: true }
    )
    const menu = layerNamed(graph, 'Menu')
    const instance = graph.createInstance(menu.id, graph.getPages()[0].id)
    if (!instance) throw new Error('No instance')
    const [control] = behaviourControls(graph, instance.id).values()
    expect(control?.options.map(({ text }) => text)).toEqual(['Profile', 'Billing', 'Log out'])
    expect(control?.listing.map(({ part }) => part)).toEqual([
      'label',
      'separator',
      'group',
      'separator'
    ])
    // The items in the group are not wrapped in a slot of their own.
    const content = graph.getChildren(menu.id).find(({ name }) => name === 'Content')
    expect(content && graph.getChildren(content.id).map(({ name }) => name)).toEqual([
      'Label',
      'Separator',
      'Group',
      'Separator',
      'Item'
    ])
  })
})
