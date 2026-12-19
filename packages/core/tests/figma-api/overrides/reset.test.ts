import { describe, expect, test } from 'bun:test'

import { createAPI } from '#core-tests/helpers/figma-api'

import type { FigmaAPI, FigmaNodeProxy } from '@open-pencil/core/figma-api'

// Each case repeats a script run in Figma (plugin API, 2026-12-18): what `removeOverrides` left.

/** An icon component with one shape, named so reset can be seen to restore names. */
function iconComponent(api: FigmaAPI, name: string) {
  const icon = api.createComponent()
  icon.name = name
  const shape = api.createRectangle()
  shape.name = 'Shape'
  icon.appendChild(shape)
  return icon
}

const shapeOf = (node: FigmaNodeProxy) => node.children[0]
/** The component an instance shows, past the component layers a nested copy links to. */
function shown(instance: FigmaNodeProxy) {
  let main = instance.mainComponent
  while (main?.type === 'INSTANCE') main = main.mainComponent
  return main?.id
}
const listed = (instance: FigmaNodeProxy) => (instance.overrides ?? []).map((entry) => entry.id)

/** A card whose slot the instance fills with two icons of its own. */
function assignedSlot() {
  const api = createAPI()
  const icon = iconComponent(api, 'Icon')
  const card = api.createComponent()
  card.createSlot()
  const copy = card.createInstance()
  const slot = copy.children[0]
  const first = icon.createInstance()
  const second = icon.createInstance()
  slot.appendChild(first)
  slot.appendChild(second)
  return { api, icon, copy, slot, first, second }
}

/** A card whose slot holds an icon by default, which the template gives an opacity and a name. */
function defaultSlot() {
  const api = createAPI()
  const icon = iconComponent(api, 'Icon')
  const card = api.createComponent()
  const slot = card.createSlot()
  const template = icon.createInstance()
  slot.appendChild(template)
  template.name = 'Badge'
  shapeOf(template).opacity = 0.6
  const copy = card.createInstance()
  const placed = copy.children[0].children[0]
  // Adding a layer makes the content the instance's own, as any edit of it does in Figma.
  const claim = () => copy.children[0].appendChild(api.createRectangle())
  return { api, icon, card, template, copy, placed, claim }
}

describe('reset and slot content', () => {
  test('resetting the card leaves an edited icon in its assigned slot as edited', () => {
    const { copy, first } = assignedSlot()
    shapeOf(first).opacity = 0.25
    copy.removeOverrides()
    expect(shapeOf(first).opacity).toBe(0.25)
    expect(listed(first)).toEqual([shapeOf(first).id])
  })

  test('resetting the card leaves an edited icon in its claimed default slot content as edited', () => {
    const { copy, placed, claim } = defaultSlot()
    claim()
    shapeOf(placed).opacity = 0.25
    copy.removeOverrides()
    expect(shapeOf(placed).opacity).toBe(0.25)
  })

  test('the card’s overrides never list its slot content', () => {
    const { copy, first } = assignedSlot()
    shapeOf(first).opacity = 0.25
    first.opacity = 0.5
    expect(listed(copy)).toEqual([])
    const claimed = defaultSlot()
    claimed.claim()
    shapeOf(claimed.placed).opacity = 0.25
    expect(listed(claimed.copy)).toEqual([])
  })

  test('an icon in assigned slot content resets to its component, and its neighbour keeps its edit', () => {
    const { first, second } = assignedSlot()
    shapeOf(first).opacity = 0.25
    shapeOf(second).opacity = 0.75
    first.removeOverrides()
    expect([shapeOf(first).opacity, shapeOf(second).opacity]).toEqual([1, 0.75])
    expect(listed(first)).toEqual([])
  })

  test('an icon in claimed default slot content resets to its own component, not the template', () => {
    const { template, placed, claim } = defaultSlot()
    claim()
    shapeOf(placed).opacity = 0.25
    placed.removeOverrides()
    expect(shapeOf(placed).opacity).toBe(1)
    expect(placed.name).toBe('Icon')
    expect(shapeOf(template).opacity).toBe(0.6)
  })

  test('untouched default slot content follows later edits of the template', () => {
    const { template, placed } = defaultSlot()
    expect(shapeOf(placed).opacity).toBe(0.6)
    shapeOf(template).opacity = 0.3
    expect(shapeOf(placed).opacity).toBe(0.3)
  })

  test('claimed default slot content stops following the template', () => {
    const { template, placed, claim } = defaultSlot()
    claim()
    shapeOf(template).opacity = 0.3
    expect(shapeOf(placed).opacity).toBe(0.6)
  })
})

/** Page holds a Card instance, which holds an Icon instance; `page` is an instance of Page. */
function nestedIcon() {
  const api = createAPI()
  const icon = iconComponent(api, 'Icon')
  const other = iconComponent(api, 'Icon2')
  shapeOf(other).opacity = 0.8
  const card = api.createComponent()
  card.name = 'Card'
  card.appendChild(icon.createInstance())
  const pageComponent = api.createComponent()
  pageComponent.name = 'Page'
  pageComponent.appendChild(card.createInstance())
  const page = pageComponent.createInstance()
  const cardCopy = page.children[0]
  const glyph = () => cardCopy.children[0]
  return { api, icon, other, card, page, cardCopy, glyph }
}

describe('reset of an instance an instance in slot content manages', () => {
  test('keeps the copy, its layer link and the name its component gives it', () => {
    const { api, icon, slot } = assignedSlot()
    const row = api.createComponent()
    row.name = 'Row'
    const named = icon.createInstance()
    named.name = 'Named'
    row.appendChild(named)
    const placed = row.createInstance()
    slot.appendChild(placed)
    const copy = placed.children[0]
    shapeOf(copy).opacity = 0.25
    copy.removeOverrides()
    expect(placed.children.map((node) => node.id)).toEqual([copy.id])
    expect(copy.name).toBe('Named')
    expect(shapeOf(copy).opacity).toBe(1)
  })
})

describe('reset and a swap', () => {
  for (const outer of ['card', 'page'] as const) {
    test(`resetting an instance inside a swap in a ${outer} resets it and keeps the swap`, () => {
      const { api, other, card, page } = nestedIcon()
      const dot = iconComponent(api, 'Dot')
      other.appendChild(dot.createInstance())
      // The swap is held by the page around the card, or by a card placed on its own.
      const top = outer === 'page' ? page.children[0] : card.createInstance()
      const swapped = () => top.children[0]
      swapped().swapComponent(other)
      const inner = swapped().children[1]
      shapeOf(inner).opacity = 0.25
      inner.removeOverrides()
      expect(shown(swapped())).toBe(other.id)
      expect(swapped().children[1].id).toBe(inner.id)
      expect(shapeOf(inner).opacity).toBe(1)
    })
  }

  for (const level of ['icon', 'card', 'page'] as const) {
    test(`resetting the ${level} puts an ordinary swap back, with edits before and after it`, () => {
      const { icon, other, page, cardCopy, glyph } = nestedIcon()
      shapeOf(glyph()).opacity = 0.25
      glyph().swapComponent(other)
      shapeOf(glyph()).opacity = 0.4
      glyph().opacity = 0.5
      const root = { icon: glyph(), card: cardCopy, page }[level]
      root.removeOverrides()
      expect(shown(glyph())).toBe(icon.id)
      expect(glyph().name).toBe('Icon')
      expect([glyph().opacity, shapeOf(glyph()).opacity]).toEqual([1, 1])
      expect(listed(page)).toEqual([])
    })
  }

  test('an icon swapped by hand in slot content and reset on itself stays swapped', () => {
    const { api, first } = assignedSlot()
    const other = iconComponent(api, 'Icon2')
    shapeOf(other).opacity = 0.8
    first.swapComponent(other)
    shapeOf(first).opacity = 0.25
    first.removeOverrides()
    expect(shown(first)).toBe(other.id)
    expect(shapeOf(first).opacity).toBe(0.8)
  })

  test('resetting the card leaves a swap in its slot content alone', () => {
    const { api, copy, first } = assignedSlot()
    const other = iconComponent(api, 'Icon2')
    first.swapComponent(other)
    copy.removeOverrides()
    expect(shown(first)).toBe(other.id)
    expect(listed(copy)).toEqual([])
  })

  test('a swap made inside the component is kept on reset', () => {
    const api = createAPI()
    const icon = iconComponent(api, 'Icon')
    const other = iconComponent(api, 'Icon2')
    const card = api.createComponent()
    card.appendChild(icon.createInstance())
    card.children[0].swapComponent(other)
    const copy = card.createInstance()
    shapeOf(copy.children[0]).opacity = 0.25
    copy.removeOverrides()
    expect(shown(copy.children[0])).toBe(other.id)
    expect(shapeOf(copy.children[0]).opacity).toBe(1)
  })
})

/** A Button whose glyph an INSTANCE_SWAP property picks, inside a Card component. */
function swapProperty() {
  const api = createAPI()
  const icon = iconComponent(api, 'Icon')
  const other = iconComponent(api, 'Icon2')
  shapeOf(other).opacity = 0.8
  const button = api.createComponent()
  button.name = 'Button'
  const property = button.addComponentProperty('Icon', 'INSTANCE_SWAP', icon.id)
  const glyph = icon.createInstance()
  button.appendChild(glyph)
  glyph.componentPropertyReferences = { mainComponent: property }
  const card = api.createComponent()
  card.appendChild(button.createInstance())
  const copy = card.createInstance()
  const nested = copy.children[0]
  if (nested.type !== 'INSTANCE') throw new Error('No nested Button')
  const glyphOf = (node: FigmaNodeProxy) => node.children[0]
  return { api, icon, other, button, property, card, copy, nested, glyphOf }
}

describe('reset and an instance swap property', () => {
  test('resetting the instance that carries the property keeps its value', () => {
    const { other, button, property, glyphOf } = swapProperty()
    const instance = button.createInstance()
    instance.setProperties({ [property]: other.id })
    shapeOf(glyphOf(instance)).opacity = 0.25
    glyphOf(instance).name = 'Renamed'
    instance.removeOverrides()
    expect(shown(glyphOf(instance))).toBe(other.id)
    expect(glyphOf(instance).name).toBe('Icon2')
    expect(shapeOf(glyphOf(instance)).opacity).toBe(0.8)
  })

  for (const level of ['nested', 'card'] as const) {
    test(`resetting the ${level} puts a property set on the nested instance back to its default`, () => {
      const { icon, other, property, copy, nested, glyphOf } = swapProperty()
      nested.setProperties({ [property]: other.id })
      const root = level === 'nested' ? nested : copy
      root.removeOverrides()
      expect(shown(glyphOf(nested))).toBe(icon.id)
      expect(glyphOf(nested).name).toBe('Icon')
      expect(shapeOf(glyphOf(nested)).opacity).toBe(1)
      expect(nested.componentProperties[property]?.value).toBe(icon.id)
    })
  }

  test('resetting only the glyph keeps the property its nested instance set', () => {
    const { other, property, nested, glyphOf } = swapProperty()
    nested.setProperties({ [property]: other.id })
    shapeOf(glyphOf(nested)).opacity = 0.25
    glyphOf(nested).removeOverrides()
    expect(shown(glyphOf(nested))).toBe(other.id)
    expect(shapeOf(glyphOf(nested)).opacity).toBe(0.8)
  })
})

describe('reset and a property swap in slot content', () => {
  /** A card's slot holds a Button whose property shows a component with a slot of its own. */
  function swappedInSlot(name: string) {
    const { api, icon, other, button, property, glyphOf } = swapProperty()
    other.name = name
    other.createSlot()
    const card = api.createComponent()
    card.createSlot()
    const copy = card.createInstance()
    const action = button.createInstance()
    copy.children[0].appendChild(action)
    action.setProperties({ [property]: other.id })
    const swapped = glyphOf(action)
    const supplied = api.createRectangle()
    swapped.children[1].appendChild(supplied)
    shapeOf(swapped).opacity = 0.25
    return { icon, other, copy, action, swapped, supplied }
  }

  for (const name of ['Icon', 'Replacement']) {
    test(`resetting the Button keeps the swap to ${name}, the same copy and its slot content`, () => {
      const { other, action, swapped, supplied } = swappedInSlot(name)
      action.removeOverrides()
      const [reset] = action.children
      expect(reset.id).toBe(swapped.id)
      expect(shown(reset)).toBe(other.id)
      expect(reset.children[1].children.map((node) => node.id)).toEqual([supplied.id])
      expect(shapeOf(reset).opacity).toBe(0.8)
    })
  }

  test('resetting the card leaves the Button in its slot as it is', () => {
    const { other, copy, action, swapped } = swappedInSlot('Replacement')
    copy.removeOverrides()
    expect(action.children[0].id).toBe(swapped.id)
    expect(shown(swapped)).toBe(other.id)
    expect(shapeOf(swapped).opacity).toBe(0.25)
  })
})

describe('reset and a renamed instance in slot content', () => {
  test('an icon renamed in assigned slot content takes its component’s name on reset', () => {
    const { first } = assignedSlot()
    first.name = 'Renamed'
    first.removeOverrides()
    expect(first.name).toBe('Icon')
  })
})

describe('reset around swaps and slots', () => {
  test('resetting a card puts a swapped icon back and keeps the content of its slot', () => {
    const { api, icon, other, card } = nestedIcon()
    icon.createSlot()
    other.createSlot()
    const copy = card.createInstance()
    const glyph = () => copy.children[0]
    glyph().swapComponent(other)
    const supplied = api.createRectangle()
    glyph().children[1].appendChild(supplied)
    copy.removeOverrides()
    expect(shown(glyph())).toBe(icon.id)
    expect(glyph().children[1].children.map((node) => node.id)).toEqual([supplied.id])
  })

  test('a component instance supplied to a swapped icon’s slot stays through a reset', () => {
    const { api, icon, other, card } = nestedIcon()
    icon.createSlot()
    other.createSlot()
    const badge = iconComponent(api, 'Badge')
    const copy = card.createInstance()
    const glyph = () => copy.children[0]
    glyph().swapComponent(other)
    const supplied = badge.createInstance()
    glyph().children[1].appendChild(supplied)
    copy.removeOverrides()
    expect(shown(glyph())).toBe(icon.id)
    expect(glyph().children[1].children.map((node) => node.id)).toEqual([supplied.id])
  })

  test('a swapped icon keeps owning its slot content after a reset, through a later swap', () => {
    const { api, icon, other, card } = nestedIcon()
    icon.createSlot()
    other.createSlot()
    const third = iconComponent(api, 'Icon3')
    third.createSlot()
    const copy = card.createInstance()
    const glyph = () => copy.children[0]
    glyph().swapComponent(other)
    const supplied = api.createRectangle()
    glyph().children[1].appendChild(supplied)
    copy.removeOverrides()
    glyph().swapComponent(third)
    expect(shown(glyph())).toBe(third.id)
    expect(glyph().children[1].children.map((node) => node.id)).toEqual([supplied.id])
  })

  test('a property value a reset puts back clears the edits of the layer it replaces', () => {
    const { api, property, card, glyphOf } = swapProperty()
    const dotted = api.createComponent()
    dotted.name = 'Dotted'
    const dot = api.createEllipse()
    dot.name = 'Shape'
    dotted.appendChild(dot)
    const squared = iconComponent(api, 'Squared')
    const template = card.children[0]
    if (template.type !== 'INSTANCE') throw new Error('No Button in the card')
    template.setProperties({ [property]: dotted.id })
    const copy = card.createInstance()
    const nested = copy.children[0]
    if (nested.type !== 'INSTANCE') throw new Error('No nested Button')
    nested.setProperties({ [property]: squared.id })
    shapeOf(glyphOf(nested)).opacity = 0.25
    copy.removeOverrides()
    expect(shown(glyphOf(nested))).toBe(dotted.id)
    expect(shapeOf(glyphOf(nested)).type).toBe('ELLIPSE')
    expect(shapeOf(glyphOf(nested)).opacity).toBe(1)
  })

  test('resetting a card puts back the swap its template’s property makes on a nested instance', () => {
    const { api, other, property, card, glyphOf } = swapProperty()
    const namesake = iconComponent(api, 'Icon2')
    const template = card.children[0]
    if (template.type !== 'INSTANCE') throw new Error('No Button in the card')
    template.setProperties({ [property]: other.id })
    const copy = card.createInstance()
    const nested = copy.children[0]
    if (nested.type !== 'INSTANCE') throw new Error('No nested Button')
    nested.setProperties({ [property]: namesake.id })
    copy.removeOverrides()
    expect(nested.componentProperties[property]?.value).toBe(other.id)
    expect(shown(glyphOf(nested))).toBe(other.id)
  })
})
