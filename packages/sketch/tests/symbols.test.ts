import { describe, expect, test } from 'bun:test'

import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'
import {
  color,
  fill,
  font,
  frame,
  rectangle,
  sharedStyle,
  style,
  swatch,
  symbolInstance,
  symbolMaster,
  text,
  textStyle
} from '@open-pencil/test-support/sketch/archive'

import { readLayers } from './helpers/read'

function named(graph: SceneGraph, root: SceneNode, name: string): SceneNode {
  const queue = graph.getChildren(root.id)
  for (const node of queue) {
    if (node.name === name) return node
    for (const child of graph.getChildren(node.id)) queue.push(child)
  }
  throw new Error(`No layer named ${name}`)
}

const label = (string: string, fields = {}) =>
  text(string, font('SFPro-Regular', 12), { name: 'Label', do_objectID: 'label', ...fields })

describe('symbols', () => {
  test('reads a symbol as a component and its instance as an instance of it', () => {
    const { graph, children } = readLayers([
      symbolMaster('button', [label('OK')], { frame: frame(0, 0, 100, 40) }),
      symbolInstance('button', {}, { name: 'Save', frame: frame(200, 0, 100, 40) })
    ])
    const [component, instance] = children
    expect(component.type).toBe('COMPONENT')
    expect(instance).toMatchObject({ type: 'INSTANCE', componentId: component.id, x: 200 })
    expect(named(graph, instance, 'Label').text).toBe('OK')
  })

  test('places a resized instance’s layers by their resizing constraints', () => {
    // 59 clears the left bit (4): pinned left only. 62 clears the right bit (1): pinned right only.
    const { graph, children } = readLayers([
      symbolMaster(
        'bar',
        [
          rectangle({ name: 'Left', frame: frame(0, 0, 10, 10), resizingConstraint: 59 }),
          rectangle({ name: 'Right', frame: frame(90, 0, 10, 10), resizingConstraint: 62 })
        ],
        { frame: frame(0, 0, 100, 10) }
      ),
      symbolInstance('bar', {}, { frame: frame(0, 50, 200, 10) })
    ])
    const instance = children[1]
    expect(named(graph, instance, 'Left').x).toBe(0)
    expect(named(graph, instance, 'Right').x).toBe(190)
  })

  test('fills an instance inside a symbol before instances of that symbol copy it', () => {
    const { graph, children } = readLayers([
      symbolInstance('outer', {}, { name: 'Outer instance' }),
      symbolMaster('outer', [
        symbolInstance('inner', {}, { name: 'Nested', do_objectID: 'nested' })
      ]),
      symbolMaster('inner', [label('Inner text')])
    ])
    const nested = named(graph, children[0], 'Nested')
    expect(nested.type).toBe('INSTANCE')
    expect(named(graph, nested, 'Label').text).toBe('Inner text')
  })

  test('shows what overflows an instance, while the symbol’s source clips as an artboard', () => {
    const { children } = readLayers([
      symbolMaster('card', [], { frame: frame(0, 0, 50, 50) }),
      symbolInstance('card', {}, { frame: frame(100, 0, 50, 50) })
    ])
    expect(children.map((node) => node.clipsContent)).toEqual([true, false])
  })

  test('leaves the symbol’s background out of its instances unless the symbol asks for it', () => {
    const background = { hasBackgroundColor: true, backgroundColor: color(1, 0, 0) }
    const { children } = readLayers([
      symbolMaster('plain', [], background),
      symbolMaster('filled', [], { ...background, includeBackgroundColorInInstance: true }),
      symbolInstance('plain'),
      symbolInstance('filled')
    ])
    expect(children.map((node) => node.fills.length)).toEqual([1, 1, 0, 1])
  })

  test('reads symbols copied from libraries onto the internal page', () => {
    const { graph, children } = readLayers([symbolInstance('remote')], {
      librarySymbols: [symbolMaster('remote', [label('From a library')])]
    })
    const component = expectDefined(graph.getNode(expectDefined(children[0].componentId)))
    expect(graph.getNode(expectDefined(component.parentId))?.internalOnly).toBe(true)
  })

  test('counts an instance whose symbol the document does not have', () => {
    const { children, skipped } = readLayers([symbolInstance('missing')])
    expect(children).toEqual([])
    expect(skipped.get('symbolInstance without its symbol')).toBe(1)
  })
})

describe('overrides', () => {
  test('sets text, colour, and visibility on the layers an override names', () => {
    const { graph, children } = readLayers([
      symbolMaster('row', [
        label('Default'),
        rectangle({ name: 'Swatch', do_objectID: 'swatch', style: style({ fills: [fill()] }) }),
        symbolInstance('icon', {}, { name: 'Icon', do_objectID: 'icon' })
      ]),
      symbolMaster('icon', [rectangle({ name: 'Glyph' })]),
      symbolInstance('row', {
        label_stringValue: 'Changed',
        'swatch_color:fill-0': color(0, 0, 1, 0.5),
        icon_symbolID: ''
      })
    ])
    const instance = children[2]
    expect(named(graph, instance, 'Label').text).toBe('Changed')
    expect(named(graph, instance, 'Swatch').fills[0]).toMatchObject({
      color: { r: 0, g: 0, b: 1, a: 1 },
      opacity: 0.5
    })
    expect(named(graph, instance, 'Icon').visible).toBe(false)
  })

  test('swaps a nested instance and reaches the layers of the symbol it swapped to', () => {
    const { graph, children } = readLayers([
      symbolMaster('row', [symbolInstance('star', {}, { name: 'Icon', do_objectID: 'icon' })]),
      symbolMaster('star', [label('Star', { do_objectID: 'star-label' })]),
      symbolMaster('heart', [label('Heart', { do_objectID: 'heart-label' })]),
      symbolInstance('row', { icon_symbolID: 'heart', 'icon/heart-label_stringValue': 'Liked' })
    ])
    // A swap names the layer after the symbol it shows, as swapping does in the editor.
    const [icon] = graph.getChildren(children[3].id)
    expect(graph.getNode(expectDefined(icon.componentId))?.name).toBe('heart')
    expect(named(graph, icon, 'Label').text).toBe('Liked')
  })

  test('reaches a layer inside a nested instance its symbol swapped itself', () => {
    // As tvOS's Dock rows swap their icons inside the row symbol, and instances of the row
    // override layers of the icon swapped in there.
    const { graph, children } = readLayers([
      symbolMaster('row', [
        symbolInstance('cell', { badge_symbolID: 'new' }, { name: 'Cell', do_objectID: 'cell' })
      ]),
      symbolMaster('cell', [symbolInstance('old', {}, { name: 'Badge', do_objectID: 'badge' })]),
      symbolMaster('old', [label('Old')]),
      symbolMaster('new', [label('New', { do_objectID: 'new-label' })]),
      symbolInstance('row', { 'cell/badge_symbolID': 'old' })
    ])
    const [badge] = graph.getChildren(named(graph, children[4], 'Cell').id)
    expect(graph.getNode(expectDefined(badge.componentId))?.name).toBe('old')
  })

  test('gives text the colour of the text style an override sets, unbound from its old swatch', () => {
    const brand = color(0, 0.4, 1)
    const attributes = font('SFPro-Regular', 20, {
      MSAttributedStringColorAttribute: color(1, 0, 0)
    })
    const { graph, children } = readLayers(
      [
        symbolMaster('row', [
          text(
            'Hi',
            font('SFPro-Regular', 12, {
              MSAttributedStringColorAttribute: { ...brand, swatchID: 'brand' }
            }),
            { name: 'Label', do_objectID: 'label' }
          )
        ]),
        symbolInstance('row', { label_textStyle: 'title' })
      ],
      {
        swatches: [swatch('brand', 'Brand', brand)],
        textStyles: [sharedStyle('title', 'Title', style({ textStyle: textStyle(attributes) }))]
      }
    )
    const node = named(graph, children[1], 'Label')
    expect(node.fills[0]).toMatchObject({ color: { r: 1, g: 0, b: 0, a: 1 } })
    expect(node.boundVariables['fills/0/color']).toBeUndefined()
  })

  test('aligns and spaces text as the text style an override sets does', () => {
    const centred = font('SFPro-Regular', 20, {
      paragraphStyle: { _class: 'paragraphStyle', alignment: 2, paragraphSpacing: 8 }
    })
    const { graph, children } = readLayers(
      [
        symbolMaster('row', [label('Default')]),
        symbolInstance('row', { label_textStyle: 'title' })
      ],
      { textStyles: [sharedStyle('title', 'Title', style({ textStyle: textStyle(centred, 1) }))] }
    )
    const node = named(graph, children[1], 'Label')
    expect(node).toMatchObject({
      textAlignHorizontal: 'CENTER',
      textAlignVertical: 'CENTER',
      paragraphSpacing: 8
    })
    const shared = graph.getSharedStyleNode(expectDefined(node.textStyleId), 'TEXT')
    expect(shared?.paragraphSpacing).toBe(8)
  })

  test('counts an override of a property no handler has, even one every object inherits', () => {
    const { skipped } = readLayers([
      symbolMaster('row', [label('Default')]),
      symbolInstance('row', { label___proto__: 'x', label_toString: 'x' })
    ])
    expect(skipped.get('override __proto__')).toBe(1)
    expect(skipped.get('override toString')).toBe(1)
  })

  test('counts overrides that name a layer the symbol no longer has, as Sketch ignores them', () => {
    const { skipped } = readLayers([
      symbolMaster('row', [label('Default')]),
      symbolInstance('row', { gone_stringValue: 'Lost' })
    ])
    expect(skipped.get('override stringValue')).toBe(1)
  })
})
