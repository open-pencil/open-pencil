import { describe, expect, test } from 'bun:test'

import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'
import { colorToFill } from '@open-pencil/scene-graph/color'
import {
  applyComponentPropertyValue,
  recordAssignmentOverride
} from '@open-pencil/scene-graph/components'
import {
  hasInstanceOverride,
  hasLayerOverride,
  instanceLayerId,
  instanceLayerSource,
  instanceMainComponent,
  recordInstanceOverride,
  renameKeptOverrides,
  setLayerOverride
} from '@open-pencil/scene-graph/instances'

/** A set with two variants and an instance of the first, left with the variant's name. */
function setWithInstance() {
  const graph = new SceneGraph()
  const pageId = graph.getPages()[0].id
  const set = graph.createNode('COMPONENT_SET', pageId, { name: 'Switch' })
  const off = graph.createNode('COMPONENT', set.id, { name: 'State=Off' })
  const on = graph.createNode('COMPONENT', set.id, { name: 'State=On' })
  const instance = graph.createInstance(off.id, pageId)
  if (!instance) throw new Error('No instance')
  return { graph, instance, on }
}

describe('swapping an instance', () => {
  test('renames an instance named after its component, as Figma does', () => {
    const { graph, instance, on } = setWithInstance()
    graph.swapInstanceComponent(instance.id, on.id)
    expect(graph.getNode(instance.id)?.name).toBe('State=On')
  })

  test('keeps the name when asked, so a view showing another variant keeps layer paths', () => {
    const { graph, instance, on } = setWithInstance()
    graph.swapInstanceComponent(instance.id, on.id, { keepName: true })
    expect(graph.getNode(instance.id)?.name).toBe('State=Off')
    expect(graph.getNode(instance.id)?.componentId).toBe(on.id)
  })
})

function must<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) {
    throw new Error('Expected a value')
  }
  return value
}

type Layers = (graph: SceneGraph, componentId: string) => void

function swappable(off: Layers, on: Layers, graph = new SceneGraph()) {
  const pageId = graph.getPages()[0].id
  const set = graph.createNode('COMPONENT_SET', pageId, { name: 'Switch' })
  const offVariant = graph.createNode('COMPONENT', set.id, { name: 'State=Off' })
  off(graph, offVariant.id)
  const onVariant = graph.createNode('COMPONENT', set.id, { name: 'State=On', y: 100 })
  on(graph, onVariant.id)
  const instance = must(graph.createInstance(offVariant.id, pageId, { x: 500 }))
  const child = (name: string, nth = 0) =>
    must(graph.getChildren(instance.id).filter((node) => node.name === name)[nth])
  const override = (nodeId: string, changes: Partial<SceneNode>) => {
    graph.updateNode(nodeId, changes)
    recordInstanceOverride(graph, nodeId, Object.keys(changes))
  }
  return { graph, instance, offVariant, onVariant, child, override }
}

const fills = [colorToFill({ r: 0, g: 0, b: 0, a: 1 })]

function rectangles(...names: string[]): Layers {
  return (graph, componentId) => {
    for (const name of names) {
      graph.createNode('RECTANGLE', componentId, { name, width: 10, height: 10 })
    }
  }
}

describe('layers of a swapped instance', () => {
  test('stay, renamed after the new layers, with their overrides when the new component has layers of the same name', () => {
    const { graph, instance, onVariant, child, override } = swappable(
      rectangles('Bg', 'Label'),
      (g, id) => {
        g.createNode('RECTANGLE', id, { name: 'Bg', width: 30, height: 10 })
        g.createNode('RECTANGLE', id, { name: 'Label', width: 10, height: 10, opacity: 0.8 })
      }
    )
    const bg = child('Bg')
    const label = child('Label')
    override(label.id, { visible: false })
    graph.swapInstanceComponent(instance.id, onVariant.id)
    const [onBg, onLabel] = onVariant.childIds
    // The same layers, named after the layers they copy now.
    expect(child('Bg')).toBe(bg)
    expect(bg.id).toBe(instanceLayerId(instance.id, [onBg]))
    expect(child('Bg').width).toBe(30)
    expect(child('Label')).toBe(label)
    expect(label.id).toBe(instanceLayerId(instance.id, [onLabel]))
    expect(child('Label').visible).toBe(false)
    expect(child('Label').opacity).toBe(0.8)
    expect(hasLayerOverride(graph, label, 'visible')).toBe(true)
    expect(instance.instanceOverrides.layers.size).toBe(1)
  })

  test('are cloned fresh for new layers, and removed with their overrides for missing ones', () => {
    const { graph, instance, onVariant, child, override } = swappable(
      rectangles('Bg', 'Badge'),
      rectangles('Icon', 'Bg')
    )
    const badge = child('Badge')
    const badgeId = badge.id
    override(badge.id, { opacity: 0.3 })
    graph.swapInstanceComponent(instance.id, onVariant.id)
    expect(graph.getChildren(instance.id).map((node) => node.name)).toEqual(['Icon', 'Bg'])
    expect(graph.getNode(badgeId)).toBeUndefined()
    expect(instance.instanceOverrides.layers.size).toBe(0)
    expect(child('Icon').id).toBe(instanceLayerId(instance.id, [onVariant.childIds[0]]))
  })

  test('match same-named siblings by their order among them', () => {
    const { graph, instance, onVariant, child, override } = swappable(
      rectangles('Item', 'Item', 'Item'),
      rectangles('Item', 'Item')
    )
    const second = child('Item', 1)
    const third = child('Item', 2)
    override(second.id, { opacity: 0.4 })
    override(third.id, { opacity: 0.2 })
    const thirdId = third.id
    graph.swapInstanceComponent(instance.id, onVariant.id)
    expect(graph.getChildren(instance.id)[1]).toBe(second)
    expect(graph.getChildren(instance.id).map((node) => node.id)).toEqual(
      onVariant.childIds.map((id) => instanceLayerId(instance.id, [id]))
    )
    expect(child('Item', 1).opacity).toBe(0.4)
    expect(graph.getNode(thirdId)).toBeUndefined()
    expect([...instance.instanceOverrides.layers.keys()]).toEqual([onVariant.childIds[1]])
  })

  test('drop a layer of the same name but another type', () => {
    const { graph, instance, onVariant, child } = swappable(rectangles('Bg'), (g, id) => {
      g.createNode('FRAME', id, { name: 'Bg' })
    })
    const bg = child('Bg')
    graph.swapInstanceComponent(instance.id, onVariant.id)
    expect(child('Bg').type).toBe('FRAME')
    expect(child('Bg').id).not.toBe(bg.id)
  })

  test('keep overrides on layers inside nested instances', () => {
    const graph = new SceneGraph()
    const pageId = graph.getPages()[0].id
    const icon = graph.createNode('COMPONENT', pageId, { name: 'Icon', x: 900 })
    graph.createNode('RECTANGLE', icon.id, { name: 'Glyph', width: 5, height: 5 })
    const set = graph.createNode('COMPONENT_SET', pageId, { name: 'Chip' })
    const variant = (name: string, y: number) => {
      const component = graph.createNode('COMPONENT', set.id, { name, y })
      graph.createNode('RECTANGLE', component.id, { name: 'Bg', width: 10, height: 10 })
      must(graph.createInstance(icon.id, component.id, { name: 'Icon' }))
      return component
    }
    const off = variant('State=Off', 0)
    const on = variant('State=On', 100)
    const chip = must(graph.createInstance(off.id, pageId, { x: 500 }))
    const nested = must(graph.getChildren(chip.id).find((node) => node.name === 'Icon'))
    const glyph = must(graph.getChildren(nested.id)[0])
    graph.updateNode(glyph.id, { visible: false })
    recordInstanceOverride(graph, glyph.id, ['visible'])
    graph.swapInstanceComponent(chip.id, on.id)
    const onIcon = must(graph.getChildren(on.id)[1])
    expect(graph.getChildren(chip.id).map((node) => node.id)).toContain(nested.id)
    expect(nested.id).toBe(instanceLayerId(chip.id, [onIcon.id]))
    expect(glyph.id).toBe(instanceLayerId(chip.id, [onIcon.id, icon.childIds[0]]))
    expect(glyph.visible).toBe(false)
    expect(hasLayerOverride(graph, glyph, 'visible')).toBe(true)
    expect(nested.componentId).toBe(icon.id)
  })

  test('keep a nested instance the owner swapped, renamed with what it shows', () => {
    const graph = new SceneGraph()
    const pageId = graph.getPages()[0].id
    const icon = graph.createNode('COMPONENT', pageId, { name: 'Icon' })
    graph.createNode('RECTANGLE', icon.id, { name: 'Glyph' })
    const star = graph.createNode('COMPONENT', pageId, { name: 'Star' })
    const point = graph.createNode('RECTANGLE', star.id, { name: 'Point' })
    const set = graph.createNode('COMPONENT_SET', pageId, { name: 'Chip' })
    const variant = (name: string) => {
      const component = graph.createNode('COMPONENT', set.id, { name })
      must(graph.createInstance(icon.id, component.id, { name: 'Icon' }))
      return component
    }
    const off = variant('State=Off')
    const on = variant('State=On')
    const chip = must(graph.createInstance(off.id, pageId))
    const nested = must(graph.getChildren(chip.id)[0])
    graph.swapInstanceComponent(nested.id, star.id)
    const starPoint = must(graph.getChildren(nested.id)[0])
    graph.updateNode(starPoint.id, { opacity: 0.4 })
    recordInstanceOverride(graph, starPoint.id, ['opacity'])

    graph.swapInstanceComponent(chip.id, on.id)

    const onIcon = on.childIds[0]
    expect(graph.getChildren(chip.id).map((node) => node.id)).toEqual([nested.id])
    expect(nested.id).toBe(instanceLayerId(chip.id, [onIcon]))
    expect(nested.componentId).toBe(star.id)
    expect(starPoint.id).toBe(instanceLayerId(chip.id, [onIcon, point.id]))
    expect(starPoint.opacity).toBe(0.4)
    expect([...chip.instanceOverrides.layers.keys()].sort()).toEqual(
      [onIcon, `${onIcon};${point.id}`].sort()
    )
    graph.syncInstances(star.id)
    graph.syncInstances(on.id)
    expect(graph.getChildren(nested.id).map((node) => node.id)).toEqual([starPoint.id])
    expect(starPoint.opacity).toBe(0.4)
  })

  test('re-apply a binding override per field, keeping the new layer’s other bindings', () => {
    const graph = new SceneGraph()
    const collection = graph.createCollection('Theme')
    const strong = graph.createVariable('Strong', 'FLOAT', collection.id, 0.9)
    const round = graph.createVariable('Round', 'FLOAT', collection.id, 6)
    const { instance, onVariant, child } = swappable(
      rectangles('Bg'),
      (g, id) => {
        const bg = g.createNode('RECTANGLE', id, { name: 'Bg', width: 10, height: 10 })
        g.bindVariable(bg.id, 'opacity', strong.id)
      },
      graph
    )
    const bg = child('Bg')
    graph.bindVariable(bg.id, 'cornerRadius', round.id)
    recordInstanceOverride(graph, bg.id, ['boundVariables/cornerRadius'])
    graph.swapInstanceComponent(instance.id, onVariant.id)
    expect(child('Bg').boundVariables).toEqual({ opacity: strong.id, cornerRadius: round.id })
  })

  test('keep their own binding of one field, taking the new layer’s fill binding', () => {
    const graph = new SceneGraph()
    const collection = graph.createCollection('Theme')
    const faint = graph.createVariable('Faint', 'FLOAT', collection.id, 0.4)
    const tone = graph.createVariable('Tone', 'COLOR', collection.id, { r: 1, g: 0, b: 0, a: 1 })
    const { instance, onVariant, child } = swappable(
      rectangles('Bg'),
      (g, id) => {
        const bg = g.createNode('RECTANGLE', id, { name: 'Bg', width: 10, height: 10, fills })
        g.bindVariable(bg.id, 'fills/0/color', tone.id)
      },
      graph
    )
    graph.bindVariable(child('Bg').id, 'opacity', faint.id)
    graph.swapInstanceComponent(instance.id, onVariant.id)
    expect(child('Bg').boundVariables).toEqual({ opacity: faint.id, 'fills/0/color': tone.id })
  })

  test('come back with their own binding of one field and the component’s current others', () => {
    const graph = new SceneGraph()
    const collection = graph.createCollection('Theme')
    const faint = graph.createVariable('Faint', 'FLOAT', collection.id, 0.4)
    const red = graph.createVariable('Red', 'COLOR', collection.id, { r: 1, g: 0, b: 0, a: 1 })
    const blue = graph.createVariable('Blue', 'COLOR', collection.id, { r: 0, g: 0, b: 1, a: 1 })
    const { instance, offVariant, onVariant, child } = swappable(
      (g, id) => {
        const bg = g.createNode('RECTANGLE', id, { name: 'Bg', width: 10, height: 10, fills })
        g.bindVariable(bg.id, 'fills/0/color', red.id)
      },
      () => undefined,
      graph
    )
    graph.bindVariable(child('Bg').id, 'opacity', faint.id)
    graph.swapInstanceComponent(instance.id, onVariant.id)
    graph.bindVariable(must(graph.getChildren(offVariant.id)[0]).id, 'fills/0/color', blue.id)
    graph.swapInstanceComponent(instance.id, offVariant.id)
    expect(child('Bg').boundVariables).toEqual({ opacity: faint.id, 'fills/0/color': blue.id })
  })
})

function captionedDialog() {
  const graph = new SceneGraph()
  const pageId = graph.getPages()[0].id
  const label = graph.createNode('COMPONENT', pageId, {
    name: 'Label',
    x: 900,
    componentPropertyDefinitions: [
      { id: 'prop:text', name: 'Text', type: 'TEXT', defaultValue: 'Text' },
      { id: 'prop:hint', name: 'Hint', type: 'TEXT', defaultValue: 'Hint' }
    ]
  })
  graph.createNode('TEXT', label.id, {
    name: 'Caption',
    text: 'Text',
    componentPropertyReferences: [{ field: 'TEXT', propertyId: 'prop:text' }]
  })
  graph.createNode('TEXT', label.id, {
    name: 'Hint',
    text: 'Hint',
    componentPropertyReferences: [{ field: 'TEXT', propertyId: 'prop:hint' }]
  })
  const set = graph.createNode('COMPONENT_SET', pageId, { name: 'Dialog' })
  const variant = (value: string, y: number) => {
    const component = graph.createNode('COMPONENT', set.id, { name: `Kind=${value}`, y })
    const nested = must(graph.createInstance(label.id, component.id, { name: 'Label' }))
    for (const definition of label.componentPropertyDefinitions) {
      applyComponentPropertyValue(graph, nested.id, definition, `${value} ${definition.name}`)
    }
    return component
  }
  const ok = variant('Ok', 0)
  const cancel = variant('Cancel', 100)
  const dialog = must(graph.createInstance(ok.id, pageId, { x: 500 }))
  const nested = must(graph.getChildren(dialog.id)[0])
  const texts = () => graph.getChildren(nested.id).map((node) => node.text)
  return { graph, label, cancel, dialog, nested, texts }
}

function badgedCards() {
  const graph = new SceneGraph()
  const pageId = graph.getPages()[0].id
  const badges = graph.createNode('COMPONENT_SET', pageId, { name: 'Badge' })
  const small = graph.createNode('COMPONENT', badges.id, { name: 'Size=S' })
  graph.createNode('RECTANGLE', small.id, { name: 'Dot', width: 4, height: 4 })
  const large = graph.createNode('COMPONENT', badges.id, { name: 'Size=L', y: 50 })
  graph.createNode('RECTANGLE', large.id, { name: 'Dot', width: 8, height: 8 })
  const cards = graph.createNode('COMPONENT_SET', pageId, { name: 'Card', x: 300 })
  const card = (value: string, y: number) => {
    const component = graph.createNode('COMPONENT', cards.id, { name: `State=${value}`, y })
    graph.createNode('RECTANGLE', component.id, { name: 'Bg', width: 20, height: 20 })
    must(graph.createInstance(small.id, component.id, { name: 'Badge' }))
    return component
  }
  const first = card('A', 0)
  const second = card('B', 100)
  const instance = must(graph.createInstance(first.id, pageId, { x: 900 }))
  return { graph, large, second, instance }
}

describe('nested copies of a swapped instance', () => {
  test('take the property values the new layer assigns', () => {
    const { graph, cancel, dialog, texts } = captionedDialog()
    graph.swapInstanceComponent(dialog.id, cancel.id)
    expect(texts()).toEqual(['Cancel Text', 'Cancel Hint'])
  })

  test('keep the property values set on them, and take the others', () => {
    const { graph, label, cancel, dialog, nested, texts } = captionedDialog()
    const text = must(label.componentPropertyDefinitions[0])
    applyComponentPropertyValue(graph, nested.id, text, 'Mine')
    recordAssignmentOverride(graph, nested.id, text.id)
    graph.swapInstanceComponent(dialog.id, cancel.id)
    expect(texts()).toEqual(['Mine', 'Cancel Hint'])
  })

  test('keep a variant chosen on them', () => {
    const { graph, large, second, instance } = badgedCards()
    const badge = must(graph.getChildren(instance.id)[1])
    graph.swapInstanceComponent(badge.id, large.id)
    graph.swapInstanceComponent(instance.id, second.id)
    expect(graph.getChildren(instance.id)[1]?.id).toBe(badge.id)
    expect(instanceMainComponent(graph, badge)?.id).toBe(large.id)
    expect(badge.name).toBe('Badge')
  })

  test('keep their IDs and overrides when renamed', () => {
    const { graph, second, instance } = badgedCards()
    const bg = must(graph.getChildren(instance.id)[0])
    graph.updateNode(bg.id, { name: 'Backdrop', opacity: 0.5 })
    recordInstanceOverride(graph, bg.id, ['name', 'opacity'])
    graph.swapInstanceComponent(instance.id, second.id)
    expect(graph.getChildren(instance.id)[0]?.id).toBe(bg.id)
    expect(bg.name).toBe('Backdrop')
    expect(bg.opacity).toBe(0.5)
  })
})

/**
 * A Tab set of two variants, each holding `layer` (a label, or a caption instance), and a Tabs
 * component holding an Off tab, with an instance of Tabs whose copy of the tab is returned.
 */
function tabsWithTemplate(
  layer: (graph: SceneGraph, variantId: string) => void,
  graph = new SceneGraph()
) {
  const pageId = graph.getPages()[0].id
  const set = graph.createNode('COMPONENT_SET', pageId, { name: 'Tab' })
  const variant = (name: string, y: number) => {
    const node = graph.createNode('COMPONENT', set.id, { name, y })
    layer(graph, node.id)
    return node
  }
  const off = variant('Selected=Off', 0)
  const on = variant('Selected=On', 40)
  const tabs = graph.createNode('COMPONENT', pageId, { name: 'Tabs', x: 300 })
  const trigger = must(graph.createInstance(off.id, tabs.id))
  const label = () =>
    must(graph.flattenTree(trigger.id).find(({ node }) => node.type === 'TEXT')?.node)
  const copyOf = () => {
    const outer = must(graph.createInstance(tabs.id, pageId, { x: 600 }))
    return must(graph.getChildren(outer.id)[0])
  }
  const copyLabel = (copy: SceneNode) =>
    must(graph.flattenTree(copy.id).find(({ node }) => node.type === 'TEXT')?.node)
  return { graph, off, on, tabs, label, copyOf, copyLabel }
}

describe('a nested copy swapped inside an outer instance', () => {
  test('keeps the text its outer component gave it, as Figma keeps a template’s override', () => {
    const { graph, off, on, label, copyOf, copyLabel } = tabsWithTemplate((g, id) => {
      g.createNode('TEXT', id, { name: 'Label', text: 'Tab' })
    })
    graph.updateNode(label().id, { text: 'Password' })
    recordInstanceOverride(graph, label().id, ['text'])
    const copy = copyOf()

    graph.swapInstanceComponent(copy.id, on.id, { keepName: true })

    expect(instanceMainComponent(graph, copy)?.id).toBe(on.id)
    expect(copyLabel(copy).text).toBe('Password')
    // And back, as Figma keeps it both ways.
    graph.swapInstanceComponent(copy.id, off.id, { keepName: true })
    expect(copyLabel(copy).text).toBe('Password')
  })

  test('keeps the label a component two levels up gave it, as a tab in Tabs in a Dialog', () => {
    const { graph, on, label, tabs, copyLabel } = tabsWithTemplate((g, id) => {
      g.createNode('TEXT', id, { name: 'Label', text: 'Tab' })
    })
    graph.updateNode(label().id, { text: 'Password' })
    recordInstanceOverride(graph, label().id, ['text'])
    const pageId = graph.getPages()[0].id
    const dialog = graph.createNode('COMPONENT', pageId, { name: 'Dialog', y: 400 })
    must(graph.createInstance(tabs.id, dialog.id))
    const outer = must(graph.createInstance(dialog.id, pageId, { y: 800 }))
    const copy = must(graph.getChildren(must(graph.getChildren(outer.id)[0]).id)[0])

    graph.swapInstanceComponent(copy.id, on.id, { keepName: true })

    expect(instanceMainComponent(graph, copy)?.id).toBe(on.id)
    expect(copyLabel(copy).text).toBe('Password')
  })

  test('keeps an override its outer component gave a nested instance that matches its copy', () => {
    const { graph, on, copyOf } = tabsWithTemplate((g, id) => {
      let caption = [...g.getAllNodes()].find((node) => node.name === 'Caption')
      if (!caption) {
        caption = g.createNode('COMPONENT', g.getPages()[0].id, { name: 'Caption', x: 900 })
        g.createNode('TEXT', caption.id, { name: 'Text', text: 'Hint' })
      }
      must(g.createInstance(caption.id, id))
    })
    const caption = (rootId: string) =>
      must(
        graph
          .flattenTree(rootId)
          .find(({ node }) => node.type === 'INSTANCE' && node.name === 'Caption')?.node
      )
    // The Tabs component hides its tab's caption, which the caption instance records itself.
    const trigger = must(
      [...graph.getAllNodes()].find(
        (node) => node.type === 'INSTANCE' && graph.getNode(node.parentId ?? '')?.name === 'Tabs'
      )
    )
    graph.updateNode(caption(trigger.id).id, { opacity: 0 })
    recordInstanceOverride(graph, caption(trigger.id).id, ['opacity'])
    const copy = copyOf()

    graph.swapInstanceComponent(copy.id, on.id, { keepName: true })

    expect(caption(copy.id).opacity).toBe(0)
  })

  test('keeps an override an instance inside the template holds, such as a caption’s', () => {
    const { graph, on, label, copyOf, copyLabel } = tabsWithTemplate((g, id) => {
      let caption = [...g.getAllNodes()].find((node) => node.name === 'Caption')
      if (!caption) {
        caption = g.createNode('COMPONENT', g.getPages()[0].id, { name: 'Caption', x: 900 })
        g.createNode('TEXT', caption.id, { name: 'Text', text: 'Caption' })
      }
      must(g.createInstance(caption.id, id))
    })
    // Edited inside the tab's caption, the caption instance holds the override.
    graph.updateNode(label().id, { text: 'Password' })
    recordInstanceOverride(graph, label().id, ['text'])
    const copy = copyOf()

    graph.swapInstanceComponent(copy.id, on.id, { keepName: true })

    expect(copyLabel(copy).text).toBe('Password')
    // The swapped copy holds the override, which a layer inside the caption still reads as its own.
    expect(hasInstanceOverride(graph, copyLabel(copy).id, 'text')).toBe(true)
  })

  test('keeps a binding its outer component gave it, and takes the new variant’s others', () => {
    const graph = new SceneGraph()
    const collection = graph.createCollection('Theme')
    const dim = graph.createVariable('Dim', 'FLOAT', collection.id, 0.5)
    const big = graph.createVariable('Big', 'FLOAT', collection.id, 20)
    const tabs = tabsWithTemplate((g, id) => {
      const text = g.createNode('TEXT', id, { name: 'Label', text: 'Tab' })
      if (g.getNode(id)?.name === 'Selected=On') g.bindVariable(text.id, 'fontSize', big.id)
    }, graph)
    // Bound inside the template's tab, which claims that one binding.
    graph.bindVariable(tabs.label().id, 'opacity', dim.id)
    const copy = tabs.copyOf()

    graph.swapInstanceComponent(copy.id, tabs.on.id, { keepName: true })

    expect(tabs.copyLabel(copy).boundVariables).toEqual({ fontSize: big.id, opacity: dim.id })
  })
})

describe('a matched copy', () => {
  test('is named after its new layer, which it copies from then on', () => {
    const { graph, instance, onVariant, child } = swappable(rectangles('Bg'), rectangles('Bg'))
    const bg = child('Bg')
    graph.swapInstanceComponent(instance.id, onVariant.id)
    const layer = must(graph.getChildren(onVariant.id)[0])
    expect(instanceLayerSource(graph, bg)).toBe(layer)
    graph.updateNode(layer.id, { opacity: 0.25 })
    graph.syncInstances(onVariant.id)
    expect(child('Bg')).toBe(bg)
    expect(bg.opacity).toBe(0.25)
  })

  test('takes the boolean operation and export settings of its new layer', () => {
    const exporting =
      (operation: SceneNode['booleanOperation'], scale: number): Layers =>
      (g, id) => {
        g.createNode('BOOLEAN_OPERATION', id, {
          name: 'Shape',
          booleanOperation: operation,
          exportSettings: [{ format: 'png', scale }]
        })
      }
    const { graph, instance, onVariant, child } = swappable(
      exporting('UNION', 1),
      exporting('SUBTRACT', 2)
    )
    const shape = child('Shape')
    graph.swapInstanceComponent(instance.id, onVariant.id)
    expect(child('Shape')).toBe(shape)
    expect(child('Shape').booleanOperation).toBe('SUBTRACT')
    expect(child('Shape').exportSettings).toEqual(
      must(graph.getChildren(onVariant.id)[0]).exportSettings
    )
  })
})

describe('layers a switch adds', () => {
  test('take the text the instance assigns their property', () => {
    const graph = new SceneGraph()
    const pageId = graph.getPages()[0].id
    const set = graph.createNode('COMPONENT_SET', pageId, {
      name: 'Chip',
      componentPropertyDefinitions: [
        { id: 'prop:label', name: 'Label', type: 'TEXT', defaultValue: 'Default' }
      ]
    })
    const bare = graph.createNode('COMPONENT', set.id, { name: 'Kind=Bare' })
    const labelled = graph.createNode('COMPONENT', set.id, { name: 'Kind=Labelled' })
    graph.createNode('TEXT', labelled.id, {
      name: 'Caption',
      text: 'Default',
      componentPropertyReferences: [{ field: 'TEXT', propertyId: 'prop:label' }]
    })
    const chip = must(graph.createInstance(bare.id, pageId))
    graph.updateNode(chip.id, { componentPropertyAssignments: { 'prop:label': 'Hi' } })

    graph.swapInstanceComponent(chip.id, labelled.id)

    expect(must(graph.getChildren(chip.id)[0]).text).toBe('Hi')
  })

  test('come back with the unit scale of a binding their overrides kept', () => {
    const graph = new SceneGraph()
    const pageId = graph.getPages()[0].id
    const collection = graph.createCollection('Size')
    const gap = graph.createVariable('Gap', 'FLOAT', collection.id, 4)
    const set = graph.createNode('COMPONENT_SET', pageId, { name: 'Chip' })
    const small = graph.createNode('COMPONENT', set.id, { name: 'Size=Small' })
    graph.createNode('FRAME', small.id, { name: 'Row', width: 10, height: 10 })
    const large = graph.createNode('COMPONENT', set.id, { name: 'Size=Large' })
    const chip = must(graph.createInstance(small.id, pageId))
    const row = must(graph.getChildren(chip.id)[0])
    // The instance binds the row's spacing, at twice the variable's value.
    setLayerOverride(graph, row, 'boundVariables/itemSpacing')
    graph.updateNode(row.id, {
      boundVariables: { itemSpacing: gap.id },
      variableBindingScales: { itemSpacing: 2 },
      itemSpacing: 8
    })

    graph.swapInstanceComponent(chip.id, large.id)
    graph.swapInstanceComponent(chip.id, small.id)

    const restored = must(graph.getChildren(chip.id)[0])
    expect(restored.boundVariables.itemSpacing).toBe(gap.id)
    expect(restored.variableBindingScales.itemSpacing).toBe(2)
  })
})

describe('overrides a switch kept', () => {
  test('are dropped from an id another instance is renamed onto', () => {
    const { graph, instance, offVariant, onVariant, child, override } = swappable(
      rectangles('Bg'),
      () => undefined
    )
    override(child('Bg').id, { opacity: 0.5 })
    graph.swapInstanceComponent(instance.id, onVariant.id)
    const other = must(graph.createInstance(onVariant.id, graph.getPages()[0].id))
    renameKeptOverrides(graph, new Map([[other.id, instance.id]]))
    graph.swapInstanceComponent(instance.id, offVariant.id)
    expect(child('Bg').opacity).toBe(1)
  })
})
