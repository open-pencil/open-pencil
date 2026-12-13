import { beforeAll, describe, expect, test } from 'bun:test'

import { buildKitGraph, exportKit } from '#kits/build'
import { roundTrip, type RoundTripReport } from '#kits/round-trip/index'
import { SHADCN_KIT } from '#kits/shadcn/kit'
import { mapValues, omit } from 'es-toolkit'

import { duplicateLibraryAssetKeys, publishableLibraryRoots } from '@open-pencil/core/library'
import { behaviourControls } from '@open-pencil/dom-css/export'
import { extractFigThumbnailFromReader } from '@open-pencil/fig'
import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import {
  missingBindings,
  readBehaviour,
  type ListingPart
} from '@open-pencil/scene-graph/behaviours'
import { imageSize } from '@open-pencil/scene-graph/images'
import { documentThumbnail } from '@open-pencil/scene-graph/thumbnail'

let graph: SceneGraph
/** The round trip of the components styled with Tailwind, which the Tailwind Variants one matches. */
let tailwindTrip: RoundTripReport | undefined

/** The first build installs shadcn/ui with its CLI, which downloads the registry and packages. */
const INSTALL_TIMEOUT = 600_000

beforeAll(async () => {
  graph = await buildKitGraph(SHADCN_KIT)
}, INSTALL_TIMEOUT)

function set(name: string): SceneNode {
  const found = [...graph.getAllNodes()].find(
    (node) => node.type === 'COMPONENT_SET' && node.name === name
  )
  if (!found) throw new Error(`No set ${name}`)
  return found
}

describe('the shadcn/ui kit', () => {
  test('makes a 2:1 frame of its own components the thumbnail, beside the cover', () => {
    const thumbnail = documentThumbnail(graph)
    if (!thumbnail) throw new Error('No thumbnail')
    expect(graph.getNode(graph.pageOf(thumbnail.id) ?? '')?.name).toBe('Cover')
    expect(thumbnail.width / thumbnail.height).toBe(2)
    const instances = graph.flattenTree(thumbnail.id).filter(({ node }) => node.type === 'INSTANCE')
    expect(instances.length).toBeGreaterThan(0)
  })

  test('writes its thumbnail into the file, as the preview file lists show', async () => {
    const file = await exportKit(graph)
    const png = await extractFigThumbnailFromReader({
      size: file.byteLength,
      read: (start, end) => Promise.resolve(file.subarray(start, end))
    })
    if (!png) throw new Error('No thumbnail in the file')
    expect(imageSize(png)).toEqual({ width: 512, height: 256 })
  })

  test('draws each component as a set of its variants', () => {
    expect(graph.getChildren(set('Button').id)).toHaveLength(72)
    expect(set('Switch').componentPropertyDefinitions.map(({ name }) => name)).toEqual([
      'Checked',
      'State',
      'Thumb'
    ])
  })

  test.each([
    ['Button', 'button'],
    ['Switch', 'switch'],
    ['Checkbox', 'checkbox'],
    ['Toggle', 'toggle'],
    ['Slider', 'slider'],
    ['Progress', 'progress'],
    ['Radio Group', 'radioGroup'],
    ['Toggle Group', 'toggleGroup'],
    ['Accordion Item', 'collapsible'],
    ['Accordion', 'accordion'],
    ['Tab', 'tab'],
    ['Tabs', 'tabs'],
    ['Collapsible', 'collapsible'],
    ['Input', 'textField'],
    ['Textarea', 'textarea'],
    ['Tooltip', 'tooltip'],
    ['Popover', 'popover'],
    ['Hover Card', 'hoverCard'],
    ['Dropdown Menu', 'dropdownMenu'],
    ['Select', 'select'],
    ['Dialog', 'dialog'],
    ['Sheet', 'dialog']
  ] as const)('makes %s behave as a %s, with nothing left to bind', (name, kind) => {
    const owner = set(name)
    const behaviour = readBehaviour(owner)
    expect(behaviour?.kind).toBe(kind)
    if (!behaviour) return
    expect(missingBindings(graph, owner, behaviour)).toEqual([])
  })

  test("marks a dialog's and a sheet's title and description, and the viewport a select lists its items in", () => {
    const parts = (name: string) => Object.keys(readBehaviour(set(name))?.parts ?? {}).sort()
    expect(parts('Dialog')).toEqual(['content', 'description', 'title', 'trigger'])
    expect(parts('Sheet')).toEqual(['content', 'description', 'title', 'trigger'])
    expect(parts('Select')).toEqual(['content', 'trigger', 'viewport'])
  })

  test.each(['Popover', 'Dialog', 'Select'])(
    'draws an open %s’s content outside the component, and a closed one’s hidden',
    (name) => {
      const owner = set(name)
      const slot = readBehaviour(owner)?.parts.content
      const content = (open: string) => {
        const variant = graph
          .getChildren(owner.id)
          .find((each) => each.componentPropertyValues.Open === open)
        if (!variant) throw new Error(`No Open=${open} variant`)
        const found = graph
          .flattenTree(variant.id)
          .find(({ node }) =>
            node.componentPropertyReferences.some((ref) => ref.propertyId === slot)
          )
        if (!found) throw new Error(`No content in Open=${open}`)
        return { variant, node: found.node }
      }
      const open = content('On')
      const bounds = (id: string) => graph.getAbsoluteBounds(id)
      expect(bounds(open.node.id).y).toBeGreaterThanOrEqual(
        bounds(open.variant.id).y + open.variant.height
      )
      expect(open.node.visible).toBe(true)
      expect(content('Off').node.visible).toBe(false)
    }
  )

  test("draws a closed accordion item's content and an unchosen tab's panel hidden, in no room", () => {
    const variant = (set: string, name: string) => {
      const found = graph.getChildren(set).find((child) => child.name === name)
      if (!found) throw new Error(`No ${name}`)
      return found
    }
    const item = set('Accordion Item').id
    const closed = variant(item, 'Border=Off, Open=Off')
    const open = variant(item, 'Border=Off, Open=On')
    const [header, content] = graph.getChildren(closed.id)
    expect([header.name, content.name, content.visible]).toEqual(['Header', 'Content', false])
    expect(closed.height).toBe(header.height)
    expect(open.height).toBeGreaterThan(closed.height)

    const [tabs] = graph.getChildren(set('Tabs').id)
    const list = graph.getChildren(tabs.id).find(({ name }) => name === 'List')
    // The list, as wide as its tabs, keeps them in auto layout, and the tabs it in theirs.
    expect([tabs.layoutMode, list?.layoutMode]).toEqual(['VERTICAL', 'HORIZONTAL'])
    const panels = graph.getChildren(tabs.id).find(({ name }) => name === 'Panels')
    expect(panels && graph.getChildren(panels.id).map(({ visible }) => visible)).toEqual([
      true,
      false
    ])
  })

  const opened = (name: string) => {
    const variant = graph
      .getChildren(set(name).id)
      .find((each) => each.componentPropertyValues.Open === 'On')
    if (!variant) throw new Error(`No open ${name}`)
    return variant
  }

  test('draws overlays open where the page writes them, as they rest once open', () => {
    for (const name of ['Tooltip', 'Popover', 'Hover Card', 'Dropdown Menu', 'Select']) {
      const variant = opened(name)
      const drawn = graph.flattenTree(variant.id).some(({ node }) => node.type === 'TEXT')
      expect([name, variant.visible, variant.opacity, variant.height > 0, drawn]).toEqual([
        name,
        true,
        1,
        true,
        true
      ])
    }
    // A dialog without the backdrop that dims the page around it.
    const dialog = opened('Dialog')
    const texts = graph
      .flattenTree(dialog.id)
      .flatMap(({ node }) => (node.type === 'TEXT' ? [node.text] : []))
    expect(texts).toContain('Edit profile')
    expect(dialog.opacity).toBe(1)
  })

  test.each<[string, ListingPart[], number]>([
    ['Dropdown Menu', ['label', 'separator', 'group', 'separator'], 4],
    ['Select', ['group', 'label'], 4]
  ])("marks %s's labels, separators, and groups, which are no options", (name, parts, items) => {
    const instance = graph.createInstance(opened(name).id, graph.getPages()[0].id)
    if (!instance) throw new Error(`No ${name} instance`)
    try {
      const control = behaviourControls(graph, instance.id).get('')
      expect(control?.listing.map(({ part }) => part)).toEqual(parts)
      const options = control?.options.map(({ text }) => text) ?? []
      expect(options).toHaveLength(items)
      expect(options).not.toContain('My Account')
    } finally {
      graph.deleteNode(instance.id)
    }
  })

  test("draws blocks as screens built from instances of the kit's components", () => {
    const page = graph.getPages().find(({ name }) => name === 'Blocks')
    if (!page) throw new Error('No Blocks page')
    const used = new Set(
      graph.flattenTree(page.id).flatMap(({ node }) => {
        const main = node.type === 'INSTANCE' ? graph.getNode(node.componentId ?? '') : undefined
        if (!main) return []
        const owner = main.parentId ? graph.getNode(main.parentId) : undefined
        return [owner?.type === 'COMPONENT_SET' ? owner.name : main.name]
      })
    )
    for (const name of ['Button', 'Input']) expect(used).toContain(name)
  })

  test.each(['Slider', 'Progress'])("makes %s's examples instances that run in preview", (name) => {
    const page = graph.getPages().find((each) => each.name === name)
    if (!page) throw new Error(`No ${name} page`)
    const owner = set(name)
    const examples = graph
      .flattenTree(page.id)
      .filter(({ node }) => node.type === 'INSTANCE')
      .filter(({ node }) => graph.getNode(node.componentId ?? '')?.parentId === owner.id)
    expect(examples.length).toBeGreaterThan(0)
  })

  // What each component generated from the kit draws, compared with the kit's own, and what
  // its code writes out by hand. A fix to the export or the kit shows here as numbers falling.
  test(
    'round-trips each component through React code',
    async () => {
      tailwindTrip = await roundTrip(SHADCN_KIT, graph)
      expect(tailwindTrip).toMatchSnapshot()
    },
    INSTALL_TIMEOUT
  )

  // Tailwind Variants chooses the same utilities by props, so its code draws what Tailwind's
  // does, whatever order Tailwind writes the utilities in and however the kit defines variants.
  test(
    'round-trips each component styled with Tailwind Variants as styled with Tailwind',
    async () => {
      const drawn = (report: RoundTripReport) => mapValues(report, (trip) => omit(trip, ['code']))
      const tailwind = tailwindTrip ?? (await roundTrip(SHADCN_KIT, graph))
      expect(drawn(await roundTrip(SHADCN_KIT, graph, 'tailwind-variants'))).toEqual(
        drawn(tailwind)
      )
    },
    INSTALL_TIMEOUT
  )

  test('gives each component it publishes a key of its name, one apiece', () => {
    // Keys from names, not file IDs, keep each component's identity from one build to the next.
    const roots = publishableLibraryRoots(graph)
    expect(roots.map((node) => node.componentKey)).not.toContain(null)
    expect(set('Button').componentKey).toBe('button')
    expect([...duplicateLibraryAssetKeys(graph)]).toEqual([])
  })

  test('leaves components that are no control as they are', () => {
    expect(readBehaviour(set('Badge'))).toBeNull()
  })

  test('puts each component on a page of its own, after a cover', () => {
    const pages = graph.getPages().map(({ name }) => name)
    expect(pages.slice(0, 4)).toEqual(['Cover', 'Foundations', 'Button', 'Badge'])
    expect(pages).toHaveLength(40)
    const switchPage = graph.getPages().find(({ name }) => name === 'Switch')
    const texts = switchPage
      ? graph
          .flattenTree(switchPage.id)
          .flatMap(({ node }) => (node.type === 'TEXT' ? [node.text] : []))
      : []
    // The page says what its documentation says, and shows shadcn's own examples.
    expect(texts).toContain(
      'A control that allows the user to toggle between checked and not checked.'
    )
    expect(texts).toContain('Airplane Mode')
  })

  test('shows the dark copies of the examples in the Dark mode', () => {
    const [collection] = graph.variableCollections.values()
    const dark = collection.modes.find(({ name }) => name === 'Dark')
    if (!dark) throw new Error('No Dark mode')
    const shown = [...graph.getAllNodes()].filter((node) => node.name === 'Dark')
    expect(shown.length).toBeGreaterThan(16)
    for (const node of shown) expect(node.variableModes[collection.id]).toBe(dark.modeId)
  })

  test('imports the light and dark themes as modes', () => {
    const [collection] = graph.variableCollections.values()
    expect(collection.modes.map(({ name }) => name)).toEqual(['Light', 'Dark'])
  })
})
