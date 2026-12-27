import { describe, expect, test } from 'bun:test'

import {
  glowSwitchSet,
  knobSwitchSet,
  switchSet
} from '#dom-css-tests/behaviours/fixtures/controls'
import {
  glyphRatingSet,
  iconButton,
  iconToolbar,
  ratingSet,
  twinIconToolbar
} from '#dom-css-tests/behaviours/fixtures/swaps'
import { layerComponents, layerMarkup } from '#dom-css/export'
import { compileTailwindCSS } from '#dom-css/import/tailwind'

import { SceneGraph, type SceneNode, type StyleRun } from '@open-pencil/scene-graph'
import { withIcon } from '@open-pencil/scene-graph/icons'
import { easingPreset } from '@open-pencil/scene-graph/variables'
import { fileText } from '@open-pencil/test-support/dom-css'

function card(graph: SceneGraph, name: string) {
  const frame = graph.createNode('FRAME', graph.getPages()[0].id, {
    name,
    x: 300,
    y: 200,
    width: 240,
    height: 120,
    layoutMode: 'VERTICAL',
    itemSpacing: 8,
    fills: [{ type: 'SOLID', color: { r: 1, g: 1, b: 1, a: 1 }, opacity: 1, visible: true }]
  })
  graph.createNode('TEXT', frame.id, { name: 'Title', text: 'Pro' })
  return frame
}

describe('layers as components', () => {
  test('a frame is a plain component of the elements it draws', async () => {
    const graph = new SceneGraph()
    const frame = card(graph, 'Pricing card')

    const [vue] = await layerComponents(graph, [frame.id], 'vue')
    const [react] = await layerComponents(graph, [frame.id], 'react')

    expect(vue?.name).toBe('PricingCard')
    const sfc = fileText(vue?.files ?? [], 'PricingCard.vue')
    expect(sfc).not.toContain('<script')
    expect(sfc).toContain('<span class="pricing-card__title">Pro</span>')
    expect(sfc).toContain('gap: 8px')
    // Where the frame sits on the canvas is not the component's.
    expect(sfc).not.toContain('300px')
    expect(react?.files.map((file) => file.path)).toEqual([
      'PricingCard.tsx',
      'PricingCard.module.css'
    ])
    expect(fileText(react?.files ?? [], 'PricingCard.tsx')).toContain(
      'export function PricingCard(props: PricingCardProps)'
    )
  })

  test('an icon from a set is drawn by Iconify, not as its paths', async () => {
    const graph = new SceneGraph()
    const button = graph.createNode('FRAME', graph.getPages()[0].id, {
      name: 'Play',
      width: 56,
      height: 56,
      layoutMode: 'HORIZONTAL'
    })
    const icon = graph.createNode('FRAME', button.id, { name: 'play', width: 26, height: 26 })
    graph.updateNode(icon.id, { pluginData: withIcon(icon, { name: 'lucide:play' }) })
    graph.createNode('VECTOR', icon.id, { name: 'path', width: 26, height: 26 })

    const [vue] = await layerComponents(graph, [button.id], 'vue')
    const [react] = await layerComponents(graph, [button.id], 'react')

    const sfc = fileText(vue?.files ?? [], 'Play.vue')
    expect(sfc).toContain(`from '@iconify/vue'`)
    expect(sfc).toMatch(/<IconifyIcon\b[^>]*icon="lucide:play"/)
    expect(sfc).not.toContain('<svg')
    const tsx = fileText(react?.files ?? [], 'Play.tsx')
    expect(tsx).toContain('from "@iconify/react"')
    expect(tsx).toMatch(/<IconifyIcon\b[^>]*icon="lucide:play"/)
  })

  test('a component set keeps its behaviour', async () => {
    const { graph, set } = switchSet()

    const [vue] = await layerComponents(graph, [set.id], 'vue')

    expect(fileText(vue?.files ?? [], `${vue?.name}.vue`)).toContain('SwitchRoot')
  })

  test('a component instance can be a behaviour part', async () => {
    const { graph, set } = knobSwitchSet()

    const [vue] = await layerComponents(graph, [set.id], 'vue')
    const [react] = await layerComponents(graph, [set.id], 'react')

    expect(fileText(vue?.files ?? [], 'Switch.vue')).toContain('<SwitchThumb')
    expect(fileText(react?.files ?? [], 'Switch.tsx')).toContain('<SwitchPrimitive.Thumb')
    // The primitive renders the part, so the knob is drawn there rather than generated.
    const components = await layerComponents(graph, [set.id], 'react')
    expect(components.map((component) => component.name)).toEqual(['Switch'])
  })

  test('variants drawing a part with other components keep one part, the rest variant’s', async () => {
    const { graph, set } = knobSwitchSet({ lit: true })

    const [vue] = await layerComponents(graph, [set.id], 'vue')

    const sfc = fileText(vue?.files ?? [], 'Switch.vue')
    expect(sfc.match(/<SwitchThumb/g)).toHaveLength(1)
    expect(sfc).toContain('<SwitchThumb class="switch__knob"')
    // The lit knob is drawn as the design draws it, in the variant that shows it.
    expect(sfc).toContain('<div class="switch__lit-knob"')
    expect(sfc).not.toContain('<LitKnob')
  })

  test('the part is the rest variant’s own frame for its slot', async () => {
    const { graph, set } = glowSwitchSet()

    const [vue] = await layerComponents(graph, [set.id], 'vue')

    const sfc = fileText(vue?.files ?? [], 'Switch.vue')
    expect(sfc.match(/<SwitchThumb/g)).toHaveLength(1)
    expect(sfc).toContain('<SwitchThumb class="switch__thumb"')
  })

  test('a component lists the layer each element draws, in the order they open', async () => {
    const { graph, set } = switchSet()
    const rest = graph.getNode(set.childIds[0])
    if (!rest) throw new Error('The switch has no variants')
    const drawn = [rest.id, rest.childIds[0]]

    for (const styling of ['css', 'tailwind'] as const) {
      const [react] = await layerComponents(graph, [set.id], 'react', { styling })
      expect(react?.files.find((file) => file.path.endsWith('.tsx'))?.layerIds).toEqual(drawn)
      // The script, template, and style blocks around a Vue template draw no layer.
      const [vue] = await layerComponents(graph, [set.id], 'vue', { styling })
      expect(vue?.files[0]?.layerIds).toEqual([
        null,
        null,
        ...drawn,
        ...(styling === 'css' ? [null] : [])
      ])
      expect((await layerMarkup(graph, [set.id], { styling })).layerIds).toEqual(drawn)
    }
  })

  test('styled with Tailwind, a component has no stylesheet', async () => {
    const graph = new SceneGraph()
    const frame = card(graph, 'Pricing card')

    const [vue] = await layerComponents(graph, [frame.id], 'vue', { styling: 'tailwind' })
    const [react] = await layerComponents(graph, [frame.id], 'react', { styling: 'tailwind' })

    expect(fileText(vue?.files ?? [], 'PricingCard.vue')).not.toContain('<style')
    expect(fileText(vue?.files ?? [], 'PricingCard.vue')).toContain('flex flex-col')
    expect(react?.files.map((file) => file.path)).toEqual(['PricingCard.tsx'])
  })

  test('layers with the same name get distinct component names', async () => {
    const graph = new SceneGraph()
    const first = card(graph, 'Card')
    const second = card(graph, 'Card')

    const components = await layerComponents(graph, [first.id, second.id], 'react')

    expect(components.map((component) => component.name)).toEqual(['Card', 'Card2'])
  })
})

describe('layers as HTML and CSS', () => {
  test('markup is indented with a class per layer, styled by one stylesheet', async () => {
    const graph = new SceneGraph()
    const frame = card(graph, 'Pricing card')

    const { html, css } = await layerMarkup(graph, [frame.id])

    expect(html).toBe(
      '<div class="pricing-card">\n  <span class="pricing-card__title">Pro</span>\n</div>'
    )
    expect(css).toContain('.pricing-card {')
    expect(css).toContain('.pricing-card .pricing-card__title {')
  })

  describe.each(['css', 'tailwind'] as const)('styled with %s', (styling) => {
    const styleRuns: StyleRun[] = [
      { start: 0, length: 4, style: { fontWeight: 700 } },
      { start: 4, length: 4, style: { italic: true } }
    ]
    const cases: [string, Partial<SceneNode>][] = [
      ['runs', { styleRuns }],
      ['runs limited to one line, which is `nowrap`', { styleRuns, maxLines: 1 }],
      [
        'paragraphs and nested lists',
        {
          text: 'Intro\nOne\nNested',
          textParagraphs: [
            { listType: 'NONE', indentation: 0 },
            { listType: 'ORDERED', indentation: 1 },
            { listType: 'ORDERED', indentation: 2 }
          ]
        }
      ],
      [
        'the pieces of a text stagger',
        {
          motionPresets: [
            {
              kind: 'text_stagger',
              offset: 0,
              settings: {
                textDelayGrouping: 'CHARACTER',
                opacityEnabled: true,
                duration: 1,
                easing: easingPreset('LINEAR')
              }
            }
          ]
        }
      ]
    ]

    test.each(cases)('a text with %s stays on one line', async (_, props) => {
      const graph = new SceneGraph()
      const frame = card(graph, 'Pricing card')
      graph.updateNode(frame.childIds[0], { text: 'Pro plan', ...props })

      const { html } = await layerMarkup(graph, [frame.id], { styling })

      // The frame's layers are indented still; what its text holds is not.
      expect(html).toMatch(/^<div [^>]*>\n {2}<(span|div) [^>]*><[^\n]+><\/\1>\n<\/div>$/)
    })

    test('a text only another variant draws stays on one line', async () => {
      const graph = new SceneGraph()
      const set = graph.createNode('COMPONENT_SET', graph.getPages()[0].id, { name: 'Badge' })
      graph.createNode('COMPONENT', set.id, { name: 'State=Empty' })
      const full = graph.createNode('COMPONENT', set.id, { name: 'State=Full' })
      graph.createNode('TEXT', full.id, { name: 'Label', text: 'Pro plan', styleRuns })

      const { html } = await layerMarkup(graph, [set.id], { styling })

      expect(html).toMatch(/^<div [^>]*>\n {2}<span [^>]*><[^\n]+><\/span>\n<\/div>$/)
    })
  })

  test('styled with Tailwind, the markup carries utilities and there is no stylesheet', async () => {
    const graph = new SceneGraph()
    const frame = card(graph, 'Pricing card')

    const { html, css } = await layerMarkup(graph, [frame.id], { styling: 'tailwind' })

    expect(html).toMatch(/^<div class="[^"]*\bflex flex-col\b[^"]*\bgap-2\b[^"]*bg-white/)
    expect(html).toContain('\n  <span class="')
    expect(css).toBe('')
  })

  test("styled with Tailwind, corners are rounded from Tailwind's radius scale", async () => {
    const graph = new SceneGraph()
    const frame = card(graph, 'Card')
    graph.updateNode(frame.id, { cornerRadius: 16 })

    const { html } = await layerMarkup(graph, [frame.id], { styling: 'tailwind' })
    const classes = /class="([^"]*)"/.exec(html)?.[1].split(' ') ?? []

    // Radius has no spacing scale: `rounded-4` would generate nothing.
    expect(classes).toContain('rounded-2xl')
    expect(await compileTailwindCSS(classes)).toContain('border-radius: var(--radius-2xl)')
  })

  test('layers named alike keep their rules apart', async () => {
    const graph = new SceneGraph()
    const first = card(graph, 'Card')
    const second = card(graph, 'Card')

    const { html } = await layerMarkup(graph, [first.id, second.id])

    expect(html).toContain('<div class="card">')
    expect(html).toContain('<div class="card-2">')
  })

  test('images are files the markup points at, not inline data', async () => {
    const graph = new SceneGraph()
    const bytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])
    const hash = 'a'.repeat(40)
    graph.images.set(hash, bytes)
    const photo = graph.createNode('RECTANGLE', graph.getPages()[0].id, {
      name: 'Photo',
      width: 80,
      height: 60,
      fills: [
        {
          type: 'IMAGE',
          imageHash: hash,
          imageScaleMode: 'FILL',
          color: { r: 0, g: 0, b: 0, a: 1 },
          opacity: 1,
          visible: true
        }
      ]
    })

    const { html, images } = await layerMarkup(graph, [photo.id], { assetBasePath: 'card.assets' })

    expect(html).toContain('src="card.assets/images/image-1.png"')
    expect(html).not.toContain('data:image')
    expect(images.map((image) => image.content)).toEqual([bytes])
  })
})

/** A button whose label is a text property. */
function labelledButton(graph: SceneGraph) {
  const button = graph.createNode('COMPONENT', graph.getPages()[0].id, {
    name: 'Button',
    width: 80,
    height: 32,
    layoutMode: 'HORIZONTAL',
    componentPropertyDefinitions: [{ id: 'label', name: 'Label', type: 'TEXT', defaultValue: 'Go' }]
  })
  graph.createNode('TEXT', button.id, {
    name: 'Label',
    text: 'Go',
    componentPropertyReferences: [{ propertyId: 'label', field: 'TEXT' }]
  })
  return button
}

describe('layers that use components', () => {
  test('use the components their instances are, generated after them', async () => {
    const graph = new SceneGraph()
    const button = labelledButton(graph)
    const frame = card(graph, 'Checkout')
    const instance = graph.createInstance(button.id, frame.id)
    if (!instance) throw new Error('No instance')
    graph.updateNode(instance.id, { componentPropertyAssignments: { label: 'Buy' } })

    const components = await layerComponents(graph, [frame.id], 'react')

    expect(components.map((component) => [component.name, component.layerId])).toEqual([
      ['Checkout', frame.id],
      ['Button', button.id]
    ])
    const checkout = fileText(components[0]?.files ?? [], 'Checkout.tsx')
    expect(checkout).toContain('import { Button } from "./Button"')
    expect(checkout).toContain('<Button')
    expect(checkout).toContain('label="Buy"')
    expect(fileText(components[1]?.files ?? [], 'Button.tsx')).toContain('label = "Go"')
  })

  test('with Tailwind, write a token from the theme as its utility', async () => {
    const graph = new SceneGraph()
    const theme = graph.createCollection('Theme')
    const primary = graph.createVariable('Primary', 'COLOR', theme.id, { r: 0, g: 0, b: 1, a: 1 })
    const frame = card(graph, 'Panel')
    graph.updateNode(frame.id, {
      fills: [{ type: 'SOLID', color: { r: 0, g: 0, b: 1, a: 1 }, opacity: 1, visible: true }],
      boundVariables: { 'fills/0/color': primary.id }
    })

    const [vue] = await layerComponents(graph, [frame.id], 'vue', { styling: 'tailwind' })
    const { html } = await layerMarkup(graph, [frame.id], { styling: 'tailwind' })

    expect(fileText(vue?.files ?? [], 'Panel.vue')).toContain('bg-primary')
    expect(html).toContain('bg-primary')
  })

  test('with Tailwind Variants, write a token from the theme as its utility in the slots', async () => {
    const graph = new SceneGraph()
    const theme = graph.createCollection('Theme')
    const primary = graph.createVariable('Primary', 'COLOR', theme.id, { r: 0, g: 0, b: 1, a: 1 })
    const frame = card(graph, 'Panel')
    graph.updateNode(frame.id, {
      fills: [{ type: 'SOLID', color: { r: 0, g: 0, b: 1, a: 1 }, opacity: 1, visible: true }],
      boundVariables: { 'fills/0/color': primary.id }
    })

    const [react] = await layerComponents(graph, [frame.id], 'react', {
      styling: 'tailwind-variants'
    })

    expect(fileText(react?.files ?? [], 'Panel.tsx')).toMatch(/root: "[^"]*\bbg-primary\b/)
  })
})

describe('instance-swap properties', () => {
  test('are content props that show the design’s instance by default', async () => {
    const graph = new SceneGraph()
    const { button } = iconButton(graph)

    const [react] = await layerComponents(graph, [button.id], 'react')
    const [vue] = await layerComponents(graph, [button.id], 'vue')

    const tsx = fileText(react?.files ?? [], 'IconButton.tsx')
    expect(tsx).toContain('icon?: ReactNode')
    expect(tsx).toContain('{showIcon && (icon ?? ')
    const sfc = fileText(vue?.files ?? [], 'IconButton.vue')
    expect(sfc).toContain('<slot v-if="showIcon" name="icon">')
    // The default is what the design draws, not a component generated for it.
    expect(react?.files.map((file) => file.path)).not.toContain('Star.tsx')
  })

  test('an instance that swaps the icon passes what it swaps in', async () => {
    const { graph, toolbar } = iconToolbar()

    const react = await layerComponents(graph, [toolbar.id], 'react')
    const vue = await layerComponents(graph, [toolbar.id], 'vue')

    expect(react.map((component) => component.name)).toEqual(['Toolbar', 'IconButton'])
    const tsx = fileText(react[0]?.files ?? [], 'Toolbar.tsx')
    expect(tsx.match(/<IconButton/g)).toHaveLength(2)
    expect(tsx.match(/icon=\{<>/g)).toHaveLength(1)
    const sfc = fileText(vue[0]?.files ?? [], 'Toolbar.vue')
    expect(sfc.match(/<template #icon>/g)).toHaveLength(1)
    expect(sfc).toMatch(/background-color: #FF0000/i)
    // The swapped-in component comes whole, with the background its own root draws.
    expect(sfc).toMatch(/\.toolbar__heart \{[^}]*background-color: #FFCCE6/i)
  })

  test('variants that swap differently pass each variant its own icon', async () => {
    const { graph, set } = ratingSet()

    const [rating] = await layerComponents(graph, [set.id], 'vue')

    const sfc = fileText(rating?.files ?? [], 'Rating.vue')
    expect(sfc.match(/<template #icon>/g)).toHaveLength(1)
    expect(sfc).toContain('<div class="rating__star">')
    expect(sfc).toContain('<div class="rating__heart">')
    expect(sfc).toMatch(/\.rating__heart \{[^}]*display: none/)
    expect(sfc).toContain('.rating[data-state="On"] .rating__star { display: none; }')
    expect(sfc).toContain('.rating[data-state="On"] .rating__heart { display: revert; }')
  })

  test('variants that swap to components of one name each keep their own', async () => {
    const { graph, set } = glyphRatingSet()

    const [rating] = await layerComponents(graph, [set.id], 'vue')

    const sfc = fileText(rating?.files ?? [], 'Rating.vue')
    expect(sfc).toContain('<div class="rating__glyph">')
    expect(sfc).toContain('<div class="rating__glyph-2">')
    // Each glyph's shape keeps its own color under a class of its own.
    expect(sfc).toMatch(/\.rating__shape \{[^}]*background-color: #0000FF/i)
    expect(sfc).toMatch(/\.rating__shape-2 \{[^}]*background-color: #00FF00/i)
  })

  test('an instance swapping a property bound to two layers draws its own layers', async () => {
    const { graph, toolbar } = twinIconToolbar()

    const [toolbarComponent] = await layerComponents(graph, [toolbar.id], 'react')

    // The component's markup, its styles being a module of their own.
    const tsx = fileText(toolbarComponent?.files ?? [], 'Toolbar.tsx')
    expect(tsx).not.toContain('<IconButton')
    expect(tsx).toContain('<div className={styles.toolbar__heart}>')
    expect(tsx).toContain('<div className={styles["toolbar__heart-2"]}>')
  })
})
