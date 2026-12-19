import { describe, expect, test } from 'bun:test'

import { named } from '#core-tests/helpers/html/kit'
import { pick } from 'es-toolkit'

import { readHTMLDocument } from '@open-pencil/core/io/formats/html/import'
import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'

const BUTTON = 'display:inline-flex;padding:6px 12px;border-radius:6px;font:14px sans-serif'
const LOOKS = { Primary: 'background:#111;color:#fff', Outline: 'border:1px solid #ccc;color:#111' }

function button(look: keyof typeof LOOKS, marks: string, label = 'Button', extra = '') {
  return `<button ${marks} style="${BUTTON};${LOOKS[look]}">${extra}${label}</button>`
}

const SET = `<div data-op-component-set="Button">
  ${button('Primary', 'data-op-component="Variant=Primary"')}
  ${button('Outline', 'data-op-component="Variant=Outline"')}
</div>`

function used(graph: SceneGraph, id: string): SceneNode {
  return named(graph, id)
}

async function page(body: string) {
  const { graph } = await readHTMLDocument(SET + body, { components: true })
  return graph
}

describe('instances a page marks', () => {
  test('are instances of the variant their marks pick, in the place of the element', async () => {
    const graph = await page(
      `<div id="row">${button('Outline', 'id="ok" data-op-instance="Button" data-op-variant="Variant=Outline"')}</div>`
    )
    const row = used(graph, 'row')
    const [instance] = graph.getChildren(row.id)
    expect(instance.type).toBe('INSTANCE')
    const main = instance.componentId ? graph.getNode(instance.componentId) : undefined
    expect(main?.componentPropertyValues).toEqual({ Variant: 'Outline' })
  })

  test('own the properties marked in them, which the component they are in does not', async () => {
    const labelled = (marks: string, label: string) =>
      `<button ${marks} style="${BUTTON};${LOOKS.Primary}"><span data-op-text="Label">${label}</span></button>`
    const { graph } = await readHTMLDocument(
      `<div data-op-component-set="Button">${labelled('data-op-component="Variant=Primary"', 'Button')}</div>
       <div data-op-component-set="Toolbar"><div data-op-component="Type=Default" style="display:flex">
         ${labelled('data-op-instance="Button" data-op-variant="Variant=Primary"', 'Save')}
       </div></div>`,
      { components: true }
    )
    const properties = (set: string) =>
      [...graph.getAllNodes()]
        .filter((node) => node.type === 'COMPONENT_SET' && node.name === set)
        .flatMap((node) => node.componentPropertyDefinitions.map(({ name }) => name))
    expect(properties('Button')).toContain('Label')
    expect(properties('Toolbar')).not.toContain('Label')
  })

  test('take the text they show as an override', async () => {
    const graph = await page(
      `<div id="row">${button('Primary', 'data-op-instance="Button" data-op-variant="Variant=Primary"', 'Submit')}</div>
       <div>${button('Primary', 'id="plain"', 'Submit')}</div>`
    )
    const [instance] = graph.getChildren(used(graph, 'row').id)
    expect(instance.type).toBe('INSTANCE')
    const text = graph
      .flattenTree(instance.id)
      .map(({ node }) => node)
      .find((node) => node.type === 'TEXT')
    expect(text?.text).toBe('Submit')
    // Laid out as the page laid the longer text out, rather than where the shorter one was.
    const [plain] = graph.getChildren(used(graph, 'plain').id)
    expect(text && pick(text, ['x', 'y', 'width', 'height'])).toEqual(
      pick(plain, ['x', 'y', 'width', 'height'])
    )
  })

  test('size themselves as the page does, whatever variable their component is sized by', async () => {
    const sized = `<div data-op-component-set="Field">
      <div data-op-component="State=Default" style="width:var(--field);height:20px;background:#eee"></div>
    </div>
    <div id="row" style="display:flex"><div data-op-instance="Field" data-op-variant="State=Default" style="width:300px;height:20px;background:#eee"></div></div>`
    const { graph } = await readHTMLDocument(sized, {
      components: true,
      cssText: ':root { --field: 240px }',
      variables: { modes: [{ name: 'Default' }] }
    })
    const [instance] = graph.getChildren(used(graph, 'row').id)
    expect(instance.type).toBe('INSTANCE')
    expect(instance.width).toBe(300)
  })

  test('keep the size the page fixes them at when their component changes', async () => {
    const { graph } = await readHTMLDocument(
      `<div data-op-component-set="Bar"><div data-op-component="State=Default" style="width:80px;height:20px;background:#eee"></div></div>
       <div id="row" style="display:flex"><div data-op-instance="Bar" data-op-variant="State=Default" style="width:160px;height:20px;background:#eee"></div></div>`,
      { components: true }
    )
    const [instance] = graph.getChildren(used(graph, 'row').id)
    expect(instance.type).toBe('INSTANCE')
    graph.syncInstances(instance.componentId ?? '')
    expect(graph.getNode(instance.id)?.width).toBe(160)
  })

  test('stay layers where their text is styled otherwise than their component', async () => {
    const graph = await page(
      `<div id="row"><button data-op-instance="Button" data-op-variant="Variant=Primary" style="${BUTTON};${LOOKS.Primary};text-decoration:underline">Button</button></div>`
    )
    const [plain] = graph.getChildren(used(graph, 'row').id)
    expect(plain.type).toBe('FRAME')
  })

  test('stay the layers they are where they draw something their variant does not', async () => {
    const icon = '<span style="display:block;width:8px;height:8px;background:red"></span>'
    const graph = await page(
      `<div id="row">${button('Primary', 'data-op-instance="Button" data-op-variant="Variant=Primary"', 'Go', icon)}${button('Primary', 'data-op-instance="Button" data-op-variant="Variant=Ghost"')}</div>`
    )
    const types = graph.getChildren(used(graph, 'row').id).map(({ type }) => type)
    expect(types).toEqual(['FRAME', 'FRAME'])
  })

  test('leave an element the page makes a component that component', async () => {
    const marked = `<div data-op-component-set="Chip">
      ${button('Primary', 'data-op-component="Variant=Primary" data-op-instance="Button" data-op-variant="Variant=Primary"')}
    </div>`
    const { graph: chips } = await readHTMLDocument(SET + marked, { components: true })
    const chip = [...chips.getAllNodes()].find((node) => node.name === 'Chip')
    expect(chip?.type).toBe('COMPONENT_SET')
    expect(chips.getChildren(chip?.id ?? '').map(({ type }) => type)).toEqual(['COMPONENT'])
  })

  test('name a component the page marks', async () => {
    await expect(
      page(`<button data-op-instance="Toggle" style="${BUTTON}">B</button>`)
    ).rejects.toThrow('The page marks an instance of Toggle, which it marks no component')
  })

  test('stay layers where they lay out what they hold otherwise than their component', async () => {
    const graph = await page(
      `<div id="row"><button data-op-instance="Button" data-op-variant="Variant=Primary" style="${BUTTON};${LOOKS.Primary};padding-left:20px">Button</button></div>`
    )
    const [plain] = graph.getChildren(used(graph, 'row').id)
    expect(plain.type).toBe('FRAME')
  })

  test('stay layers where their text styles a run otherwise than their component', async () => {
    const note = (marks: string, text: string) =>
      `<p ${marks} style="font:14px sans-serif;background:#eee">${text}</p>`
    const { graph } = await readHTMLDocument(
      `${note('data-op-component="Note"', 'Go now')}<div id="row">${note('data-op-instance="Note"', 'Go <b>now</b>')}${note('data-op-instance="Note"', 'Go now')}</div>`,
      { components: true }
    )
    const types = graph.getChildren(used(graph, 'row').id).map(({ type }) => type)
    expect(types).toEqual(['FRAME', 'INSTANCE'])
  })

  test("take their component's size for a layer the page fixes at another, once their component changes", async () => {
    const bar = (marks: string, width: number) =>
      `<div ${marks} style="display:flex;padding:2px;background:#eee"><div style="width:${width}px;height:4px;background:#111"></div></div>`
    const { graph } = await readHTMLDocument(
      `${bar('data-op-component="Bar"', 40)}<div id="row">${bar('data-op-instance="Bar"', 80)}</div>`,
      { components: true }
    )
    const [instance] = graph.getChildren(used(graph, 'row').id)
    expect(instance.type).toBe('INSTANCE')
    // Drawn as the page has it until the component is next synced: only an instance has a size of
    // its own.
    expect(graph.getChildren(instance.id)[0].width).toBe(80)
    graph.syncInstances(instance.componentId ?? '')
    const [fill] = graph.getChildren(instance.id)
    expect(fill.width).toBe(40)
  })

  test('name a component the page marks inside an instance another replaces', async () => {
    const inner = `<span data-op-instance="Toggle">Button</span>`
    await expect(
      page(
        `<div id="row">${button('Primary', 'data-op-instance="Button" data-op-variant="Variant=Primary"', inner)}</div>`
      )
    ).rejects.toThrow('The page marks an instance of Toggle, which it marks no component')
  })

  test("keep a layer the page fixes fixed where their component hugs it, at their component's size", async () => {
    const bar = (marks: string, inner: string) =>
      `<div ${marks} style="display:flex;padding:2px;background:#eee"><div style="display:flex;${inner}background:#111"><span style="display:block;width:8px;height:4px"></span></div></div>`
    const { graph } = await readHTMLDocument(
      `${bar('data-op-component="Bar"', '')}<div id="row">${bar('data-op-instance="Bar"', 'width:80px;')}</div>`,
      { components: true }
    )
    const [instance] = graph.getChildren(used(graph, 'row').id)
    expect(instance.type).toBe('INSTANCE')
    graph.syncInstances(instance.componentId ?? '')
    const [fill] = graph.getChildren(instance.id)
    expect(fill.width).toBe(8)
    expect(fill.primaryAxisSizing).toBe('FIXED')
  })

  test('stay layers where an instance inside them is of another component than their own', async () => {
    const icon = (marks: string) =>
      `<span ${marks} style="display:block;width:8px;height:8px;background:#111"></span>`
    const tag = (marks: string, inner: string) =>
      `<div ${marks} style="display:flex;padding:2px;background:#eee">${inner}</div>`
    const { graph } = await readHTMLDocument(
      icon('data-op-component="IconA"') +
        icon('data-op-component="IconB"') +
        tag('data-op-component="Tag"', icon('data-op-instance="IconA"')) +
        `<div id="row">${tag('data-op-instance="Tag"', icon('data-op-instance="IconB"'))}${tag('data-op-instance="Tag"', icon('data-op-instance="IconA"'))}</div>`,
      { components: true }
    )
    const types = graph.getChildren(used(graph, 'row').id).map(({ type }) => type)
    expect(types).toEqual(['FRAME', 'INSTANCE'])
  })
})
