import { describe, expect, test } from 'bun:test'

import { bound, kit } from '#core-tests/helpers/html/kit'

import { exportFigFile, parseFigFile } from '@open-pencil/core/io/formats/fig'
import { readHTMLDocument } from '@open-pencil/core/io/formats/html/import'
import { layerNamed } from '@open-pencil/test-support/traversal'

describe('components a page marks', () => {
  test('become a set with its variants and one property they share', async () => {
    const set = layerNamed(await kit(), 'Button')
    expect(set.type).toBe('COMPONENT_SET')
    expect(
      set.componentPropertyDefinitions.map(({ name, type, defaultValue, variantOptions }) => ({
        name,
        type,
        defaultValue,
        variantOptions
      }))
    ).toEqual([
      {
        name: 'State',
        type: 'VARIANT',
        defaultValue: 'Rest',
        variantOptions: ['Rest', 'Hover', 'Focus', 'Outline']
      },
      { name: 'Label', type: 'TEXT', defaultValue: 'Save', variantOptions: undefined }
    ])
  })

  test('take slots and visibility, and survive a .fig round trip', async () => {
    const bytes = await exportFigFile(await kit())
    const graph = await parseFigFile(bytes.slice().buffer)
    const card = layerNamed(graph, 'Card')
    expect(card.type).toBe('COMPONENT')
    expect(card.componentPropertyDefinitions.map(({ name, type }) => [name, type]).sort()).toEqual([
      ['Content', 'SLOT'],
      ['Hint', 'BOOLEAN']
    ])
    expect(layerNamed(graph, 'Button').componentPropertyDefinitions).toHaveLength(2)
    expect(bound(graph, layerNamed(graph, 'State=Rest'), 'fills/0/color')).toBe('primary')
  })

  test('keep the look of the element that held a set', async () => {
    const { graph } = await readHTMLDocument(
      '<div data-op-component-set="Dot" style="padding:10px;background:var(--brand)"><i data-op-component="Size=S" style="display:block;width:9px;height:9px;background:blue"></i></div>',
      { cssText: ':root { --brand: #ff0000 }', variables: {}, components: true }
    )
    const set = layerNamed(graph, 'Dot')
    expect(set.fills).toHaveLength(1)
    expect(bound(graph, set, 'fills/0/color')).toBe('brand')
    expect(layerNamed(graph, 'Size=S')).toMatchObject({ x: 10, y: 10 })
  })

  test('paint nothing behind text they wrap', async () => {
    const { graph } = await readHTMLDocument(
      '<p data-op-component="Label" style="color:white">Hi</p>',
      { components: true }
    )
    expect(layerNamed(graph, 'Label')).toMatchObject({ type: 'COMPONENT', fills: [] })
  })

  test('leave out a box beside them that shows nothing and takes no room', async () => {
    const hidden = '<input type="checkbox" aria-hidden="true" style="position:absolute;opacity:0">'
    const { graph } = await readHTMLDocument(
      `<div data-op-component-set="Check"><button data-op-component="Checked=false">A</button>${hidden}<button data-op-component="Checked=true">B</button>${hidden}</div>`,
      { components: true }
    )
    const set = layerNamed(graph, 'Check')
    expect(graph.getChildren(set.id).map((child) => child.type)).toEqual(['COMPONENT', 'COMPONENT'])
  })

  test('leave out a marked box that shows nothing, with its marks', async () => {
    const { graph } = await readHTMLDocument(
      '<div data-op-component-set="Check"><button data-op-component="Checked=false">A</button><i data-op-component="Ghost" style="position:absolute;opacity:0">x</i></div>',
      { components: true }
    )
    expect(graph.getChildren(layerNamed(graph, 'Check').id).map((child) => child.name)).toEqual([
      'Checked=false'
    ])
  })

  test('stay hidden where the page marks them hidden, a set as its components', async () => {
    const { graph } = await readHTMLDocument(
      `<div data-op-component="Card" data-op-hidden style="width:40px;height:40px"></div>
      <div data-op-component-set="Chip" data-op-hidden>
        <div data-op-component="Size=Small" style="width:20px;height:20px"></div>
      </div>`,
      { components: true }
    )
    expect([layerNamed(graph, 'Card').visible, layerNamed(graph, 'Chip').visible]).toEqual([
      false,
      false
    ])
  })

  test('refuse a mark on a word inside a sentence', async () => {
    await expect(
      readHTMLDocument('<p>A <b data-op-text="Label">B</b> C</p>', { components: true })
    ).rejects.toThrow('has no layer')
  })

  test('refuse a property marked outside a component', async () => {
    await expect(
      readHTMLDocument('<p data-op-text="Label">Hi</p>', { components: true })
    ).rejects.toThrow('outside a component')
  })
})
