import { beforeAll, describe, expect, test } from 'bun:test'

import { FigmaAPI, type FigmaNodeProxy } from '@open-pencil/core/figma-api'
import { SceneGraph } from '@open-pencil/scene-graph'
import { hasLayerOverride, recordInstanceOverride } from '@open-pencil/scene-graph/instances'
import { claimSlotContent, slotScope } from '@open-pencil/scene-graph/slots'
import { expectDefined } from '@open-pencil/test-support/assert'
import { registerTestFont } from '@open-pencil/test-support/fonts/bundled'

import { instanceOverrides } from '#core/figma-api/overrides'

beforeAll(() => registerTestFont())

// Each case repeats a script run in Figma desktop 126; the lists are what Figma returned.

const solid = (r: number, g: number, b: number) => ({
  type: 'SOLID' as const,
  color: { r, g, b, a: 1 },
  opacity: 1,
  visible: true
})

function setup({ stroked = false } = {}) {
  const graph = new SceneGraph()
  const figma = new FigmaAPI(graph)
  const icon = figma.createComponent()
  icon.name = 'Icon'
  icon.resize(16, 16)
  const dot = figma.createEllipse()
  dot.name = 'Dot'
  dot.resize(16, 16)
  icon.appendChild(dot)
  const card = figma.createComponent()
  card.name = 'Card'
  card.resize(200, 120)
  card.layoutMode = 'VERTICAL'
  const label = figma.createText()
  label.name = 'Label'
  label.characters = 'Hello'
  card.appendChild(label)
  const box = figma.createRectangle()
  box.name = 'Box'
  box.resize(50, 20)
  box.fills = [solid(1, 0, 0)]
  if (stroked) box.strokes = [solid(0, 0, 1)]
  card.appendChild(box)
  const row = figma.createFrame()
  row.name = 'Row'
  row.layoutMode = 'HORIZONTAL'
  row.resize(100, 30)
  card.appendChild(row)
  const nested = icon.createInstance()
  nested.name = 'Nested'
  row.appendChild(nested)
  const show = card.addComponentProperty('Show', 'BOOLEAN', true)
  box.componentPropertyReferences = { visible: show }
  const instance = card.createInstance()
  const find = (name: string) => {
    const found = instance.findOne((node: FigmaNodeProxy) => node.name === name)
    if (!found) throw new Error(`Missing ${name}`)
    return found
  }
  // Names each entry by its layer, as the Figma script printed them.
  const overrides = () =>
    (instance.overrides ?? []).map((entry) => {
      const layer =
        entry.id === instance.id
          ? 'SELF'
          : instance.findOne((node: FigmaNodeProxy) => node.id === entry.id)?.name
      return `${layer}: ${entry.overriddenFields.join(',')}`
    })
  return { graph, figma, icon, card, instance, find, overrides, show }
}

describe('instance.overrides', () => {
  test('an untouched instance and its component have none to list', () => {
    const { card, overrides } = setup()
    expect(overrides()).toEqual([])
    expect(card.overrides).toBeUndefined()
  })

  test('lists each edited layer once, under Figma’s field names', () => {
    const { find, overrides } = setup()
    find('Box').fills = [solid(0, 1, 0)]
    find('Box').strokeWeight = 3
    find('Box').cornerRadius = 4
    find('Row').primaryAxisAlignItems = 'CENTER'
    find('Row').itemSpacing = 7
    expect(overrides()).toEqual([
      'Box: bottomLeftRadius,bottomRightRadius,cornerRadius,fills,strokeBottomWeight,strokeLeftWeight,strokeRightWeight,stokeTopWeight,strokeWeight,topLeftRadius,topRightRadius',
      'Row: itemSpacing,primaryAxisAlignItems'
    ])
  })

  // Setting one side apart keeps the other three at the stroke's weight, so the instance owns all
  // four: a later component edit must not move the sides it kept.
  test('records every side when the first side of an instance layer is set apart', () => {
    const { card, find, overrides } = setup()
    find('Box').strokes = [solid(0, 0, 1)]
    find('Box').strokeWeight = 2
    find('Box').strokeRightWeight = 20
    const box = card.findOne((node: FigmaNodeProxy) => node.name === 'Box')
    if (!box) throw new Error('Missing Box')
    box.strokeWeight = 9
    expect(overrides()).toEqual([
      'Box: strokeBottomWeight,strokeLeftWeight,strokeRightWeight,strokes,stokeTopWeight,strokeWeight'
    ])
    expect([
      find('Box').strokeTopWeight,
      find('Box').strokeRightWeight,
      find('Box').strokeBottomWeight,
      find('Box').strokeLeftWeight
    ]).toEqual([2, 20, 2, 2])
  })

  // A stroke's line fields are the layer's, apart from its paint: a cap or join is no paint edit,
  // and one side set apart lists that side alone, the others still being the stroke's weight.
  test.each([
    [
      'strokeCap',
      (box: FigmaNodeProxy) => (box.strokeCap = 'ROUND'),
      'strokeCap',
      { cap: 'ROUND' }
    ],
    [
      'strokeJoin',
      (box: FigmaNodeProxy) => (box.strokeJoin = 'ROUND'),
      'strokeJoin',
      { join: 'ROUND' }
    ],
    [
      'dashPattern',
      (box: FigmaNodeProxy) => (box.dashPattern = [4, 2]),
      'dashPattern',
      { dashPattern: [4, 2] }
    ],
    ['strokeTopWeight', (box: FigmaNodeProxy) => (box.strokeTopWeight = 5), 'stokeTopWeight', {}]
  ])('lists a stroke’s %s without its paints', (_, edit, listed, line) => {
    const { graph, find, overrides } = setup({ stroked: true })
    edit(find('Box'))
    expect(overrides()).toEqual([`Box: ${listed}`])
    // The layer's stroke draws with the new line value, and its paints stay the component's.
    const box = expectDefined(graph.getNode(find('Box').id))
    expect(box.strokes[0]).toMatchObject(line)
    expect(hasLayerOverride(graph, box, 'strokes')).toBe(false)
  })

  test('lists a nested instance’s property value, but not the instance’s own', () => {
    const { icon, instance, overrides } = setup()
    const tint = icon.addComponentProperty('Tint', 'TEXT', 'Red')
    const row = instance.children[2]
    const nested = row?.type === 'FRAME' ? row.children[0] : undefined
    if (nested?.type !== 'INSTANCE') throw new Error('No nested instance')
    nested.setProperties({ [tint]: 'Blue' })
    expect(overrides()).toEqual(['Nested: componentProperties'])
    const loose = icon.createInstance()
    loose.setProperties({ [tint]: 'Blue' })
    expect(loose.overrides).toEqual([])
    expect(instance.overrides).toHaveLength(1)
  })

  test('lists an instance unlocked from its component’s aspect ratio', () => {
    const { card, overrides } = setup()
    card.lockAspectRatio()
    const locked = card.createInstance()
    locked.unlockAspectRatio()
    expect(locked.overrides?.map((entry) => entry.overriddenFields)).toEqual([
      ['targetAspectRatio']
    ])
    expect(locked.targetAspectRatio).toBeNull()
    expect(overrides()).toEqual([])
  })

  test('lists the instance’s own size once its layers grow it, and a nested instance’s layers', () => {
    const { find, overrides } = setup()
    find('Label').fontSize = 30
    find('Dot').fills = [solid(0, 0, 1)]
    find('Nested').opacity = 0.5
    expect(overrides()).toEqual([
      'SELF: height,width',
      'Label: fontSize',
      'Nested: opacity',
      'Dot: fills'
    ])
    expect(find('Nested').overrides?.map((entry) => entry.overriddenFields)).toEqual([
      ['opacity'],
      ['fills']
    ])
  })

  test('leaves out a value set to what the layer has and a property’s value, but not the size it gives', () => {
    const { instance, find, overrides, show } = setup()
    find('Label').characters = 'Hello'
    find('Box').fills = [solid(1, 0, 0)]
    expect(overrides()).toEqual([])
    // The hidden box shrinks the hugging instance.
    instance.setProperties({ [show]: false })
    expect(overrides()).toEqual(['SELF: height,width'])
  })
})

describe('a nested swap in an instance', () => {
  // Figma desktop 126: a Tabs component relabels the caption inside its tab; after a swap of the
  // tab in an instance of Tabs the label stays, and the instance lists it.
  test('keeps and lists the text its component gave a layer of a nested instance', () => {
    const figma = new FigmaAPI(new SceneGraph())
    const caption = figma.createComponent()
    caption.name = 'Caption'
    const text = figma.createText()
    text.characters = 'Tab'
    caption.appendChild(text)
    const variant = (name: string) => {
      const node = figma.createComponent()
      node.name = name
      node.appendChild(caption.createInstance())
      return node
    }
    const off = variant('Selected=Off')
    const on = variant('Selected=On')
    figma.combineAsVariants([off, on], figma.currentPage)
    const tabs = figma.createComponent()
    tabs.name = 'Tabs'
    const trigger = off.createInstance()
    tabs.appendChild(trigger)
    const label = trigger.findOne((node) => node.type === 'TEXT')
    if (!label || label.type !== 'TEXT') throw new Error('No label')
    label.characters = 'Password'
    const outer = tabs.createInstance()
    const nested = outer.children[0]
    if (nested?.type !== 'INSTANCE') throw new Error('No nested tab')

    nested.swapComponent(on)

    const copied = nested.findOne((node) => node.type === 'TEXT')
    expect(copied?.type === 'TEXT' && copied.characters).toBe('Password')
    expect(outer.overrides.find((entry) => entry.id === copied?.id)?.overriddenFields).toContain(
      'characters'
    )
  })
})

describe('instance.resetOverrides', () => {
  test('returns the instance and the ones inside it to their components', () => {
    const { card, instance, find, overrides } = setup()
    find('Dot').fills = [solid(0, 0, 1)]
    find('Label').fontSize = 30
    find('Nested').opacity = 0.5
    instance.resize(260, 160)
    instance.resetOverrides()
    expect(overrides()).toEqual([])
    expect([instance.width, instance.height]).toEqual([card.width, card.height])
    expect([find('Label').fontSize, find('Nested').opacity]).toEqual([12, 1])
    const componentDot = card.findOne((node: FigmaNodeProxy) => node.name === 'Dot')
    expect(find('Dot').fills).toEqual(componentDot?.fills ?? [])
  })

  test('keeps the values component properties set, and the size they give', () => {
    const { instance, find, overrides, show } = setup()
    instance.setProperties({ [show]: false })
    find('Label').fontSize = 30
    instance.resetOverrides()
    expect([find('Box').visible, find('Label').fontSize]).toEqual([false, 12])
    expect(overrides()).toEqual(['SELF: height,width'])
  })

  test('on a nested instance resets only what is inside it', () => {
    const { find, overrides } = setup()
    find('Dot').fills = [solid(0, 0, 1)]
    find('Label').fontSize = 30
    find('Nested').resetOverrides()
    expect(overrides()).toEqual(['SELF: height,width', 'Label: fontSize'])
  })

  test('is an instance’s alone', () => {
    const { card } = setup()
    expect('resetOverrides' in card).toBe(false)
  })
})

describe('a detached instance', () => {
  test('is a frame without the instance’s override members', () => {
    const { instance } = setup()
    const frame = instance.detachInstance()
    expect(['overrides', 'removeOverrides', 'resetOverrides'].map((name) => name in frame)).toEqual(
      [false, false, false]
    )
    // A reference kept from before refuses them.
    expect(instance.overrides).toBeUndefined()
    expect(() => instance.removeOverrides()).toThrow(
      'removeOverrides() can only be called on instances'
    )
  })
})

describe('instance.removeOverrides', () => {
  test('does what resetOverrides does, under the name Figma gives it now', () => {
    const { card, instance, find, overrides, show } = setup()
    instance.setProperties({ [show]: false })
    find('Label').fontSize = 30
    find('Nested').opacity = 0.5
    instance.removeOverrides()
    expect([find('Box').visible, find('Label').fontSize, find('Nested').opacity]).toEqual([
      false,
      12,
      1
    ])
    expect(overrides()).toEqual(['SELF: height,width'])
    expect('removeOverrides' in card).toBe(false)
  })
})

describe('an instance placed in a slot an instance owns', () => {
  test('lists a field only while it differs from its own component', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0].id
    const icon = graph.createNode('COMPONENT', page, { name: 'Icon', opacity: 1 })
    const panel = graph.createNode('COMPONENT', page, {
      name: 'Panel',
      componentPropertyDefinitions: [{ id: 'body', name: 'Body', type: 'SLOT', defaultValue: '' }]
    })
    graph.createNode('FRAME', panel.id, {
      name: 'Body',
      componentPropertyReferences: [{ propertyId: 'body', field: 'SLOT_CONTENT' }]
    })
    const instance = expectDefined(graph.createInstance(panel.id, page))
    const slot = graph.getChildren(instance.id)[0]
    const scope = slotScope(graph, slot.id)
    if (scope.kind !== 'slot') throw new Error(`Expected a slot, got ${scope.kind}`)
    claimSlotContent(graph, scope)
    const placed = expectDefined(graph.createInstance(icon.id, slot.id))
    recordInstanceOverride(graph, placed.id, ['opacity'])

    expect(instanceOverrides(graph, instance).map((entry) => entry.id)).not.toContain(placed.id)
    graph.updateNode(placed.id, { opacity: 0.5 })
    expect(instanceOverrides(graph, instance)).toContainEqual({
      id: placed.id,
      overriddenFields: ['opacity']
    })
  })
})
