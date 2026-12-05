import { describe, expect, test } from 'bun:test'

import { readHTMLDocument } from '#core/io/formats/html/import'

describe('box styles', () => {
  test('a box that hides its overflow on one axis clips what it holds', async () => {
    const { graph } = await readHTMLDocument(
      '<div style="width:50px;height:20px;overflow-x:hidden"><div style="width:100px;height:10px;background:#f00"></div></div>'
    )
    const box = graph.getChildren(graph.getPages()[0].id)[0]

    expect(box?.clipsContent).toBe(true)
  })

  test('a fully round corner keeps a radius a layer can edit', async () => {
    const { graph } = await readHTMLDocument(
      '<div style="width:40px;height:20px;background:#f00;border-radius:calc(infinity * 1px)"></div>'
    )
    const box = graph.getChildren(graph.getPages()[0].id)[0]

    expect(box?.cornerRadius).toBe(9999)
  })

  test("a display: contents element's children are its parent's, as CSS lays them out", async () => {
    const { graph } = await readHTMLDocument(
      `<div data-op-component-set="Dot" style="display:flex;gap:8px"><div style="display:contents"><span data-op-component="State=Off" style="display:block;width:16px;height:16px;background:#ccc"></span></div><div style="display:contents"><span data-op-component="State=On" style="display:block;width:16px;height:16px;background:#111"></span></div></div>`,
      { components: true }
    )
    const set = [...graph.getAllNodes()].find((node) => node.name === 'Dot')
    expect(set?.type).toBe('COMPONENT_SET')
    expect(graph.getChildren(set?.id ?? '').map(({ name, x }) => [name, x])).toEqual([
      ['State=Off', 0],
      ['State=On', 24]
    ])
  })

  test('a display: contents element the page marks keeps its layer', async () => {
    const { graph } = await readHTMLDocument(
      `<div data-op-component-set="Pair" style="display:contents"><span data-op-component="State=A" style="display:block;width:16px;height:16px;background:#ccc"></span><span data-op-component="State=B" style="display:block;width:16px;height:16px;background:#111"></span></div>`,
      { components: true }
    )
    const set = [...graph.getAllNodes()].find((node) => node.name === 'Pair')
    expect(set?.type).toBe('COMPONENT_SET')
  })

  test('a variant mark without an instance mark leaves inline text as it is', async () => {
    const { graph } = await readHTMLDocument(
      `<p style="font:14px sans-serif">Hi <span data-op-variant="Size=Small">there</span></p>`,
      { components: true }
    )
    const text = [...graph.getAllNodes()].find((node) => node.type === 'TEXT')
    expect(text?.text).toBe('Hi there')
  })
})
