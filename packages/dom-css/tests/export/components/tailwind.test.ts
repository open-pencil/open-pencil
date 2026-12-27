import { afterAll, describe, expect, test } from 'bun:test'

import { buttonSet, switchSet } from '#dom-css-tests/behaviours/fixtures/controls'
import { textFieldSet } from '#dom-css-tests/behaviours/fixtures/fields'
import { tabsComponent } from '#dom-css-tests/behaviours/fixtures/groups'
import { sizedPopoverSet } from '#dom-css-tests/behaviours/fixtures/overlays'
import { plainBadgeSet } from '#dom-css-tests/behaviours/fixtures/plain'
import { COLORS } from '#dom-css-tests/behaviours/fixtures/sets'
import * as sfc from '#dom-css-tests/export/components/sfc'
import { shaderHeroSet } from '#dom-css-tests/export/components/shader-fixtures'
import * as tsx from '#dom-css-tests/export/components/tsx'
import { layerMarkup } from '#dom-css/export'
import { twirl } from 'twirlwind'

import { SceneGraph } from '@open-pencil/scene-graph'
import { fileText } from '@open-pencil/test-support/dom-css'

/**
 * A chip without a behaviour: its size sets its width and shows a badge, its tone its fill, and
 * large and danger together a fill of their own.
 */
function chipSet() {
  const graph = new SceneGraph()
  const set = graph.createNode('COMPONENT_SET', graph.getPages()[0].id, {
    name: 'Chip',
    componentPropertyDefinitions: [
      variantProperty('Size', ['Small', 'Large']),
      variantProperty('Tone', ['Neutral', 'Danger'])
    ]
  })
  for (const size of ['Small', 'Large'])
    for (const tone of ['Neutral', 'Danger']) {
      const large = size === 'Large'
      const variant = graph.createNode('COMPONENT', set.id, {
        name: `Size=${size}, Tone=${tone}`,
        componentPropertyValues: { Size: size, Tone: tone },
        width: large ? 64 : 40,
        height: 24,
        fills: tone === 'Danger' ? (large ? COLORS.error : COLORS.on) : COLORS.off
      })
      // A badge only the large chip shows, hidden at rest.
      graph.createNode('FRAME', variant.id, { name: 'Badge', width: 8, height: 8, visible: large })
    }
  return { graph, set: graph.getNode(set.id) ?? set }
}

/**
 * A chip whose danger tone fills it, large and danger together in a fill of their own, and an
 * outline on top of both in a third: a compound of three props over one of two. Its outline is a
 * `true`/`false` property, and its label a text property named `Tv`, as the import is.
 */
function outlinedChipSet() {
  const graph = new SceneGraph()
  const set = graph.createNode('COMPONENT_SET', graph.getPages()[0].id, {
    name: 'Chip',
    componentPropertyDefinitions: [
      variantProperty('Size', ['Small', 'Large']),
      variantProperty('Tone', ['Neutral', 'Danger']),
      variantProperty('Outlined', ['false', 'true']),
      { id: 'tv', name: 'Tv', type: 'TEXT', defaultValue: 'Chip' }
    ]
  })
  for (const size of ['Small', 'Large'])
    for (const tone of ['Neutral', 'Danger'])
      for (const outlined of ['false', 'true']) {
        const strong = size === 'Large' && tone === 'Danger'
        const fill = strong ? (outlined === 'true' ? COLORS.hover : COLORS.error) : COLORS.on
        const variant = graph.createNode('COMPONENT', set.id, {
          name: `Size=${size}, Tone=${tone}, Outlined=${outlined}`,
          componentPropertyValues: { Size: size, Tone: tone, Outlined: outlined },
          width: 40,
          height: 24,
          fills: tone === 'Danger' ? fill : COLORS.off
        })
        graph.createNode('TEXT', variant.id, {
          name: 'Label',
          text: 'Chip',
          componentPropertyReferences: [{ propertyId: 'tv', field: 'TEXT' }]
        })
      }
  return { graph, set: graph.getNode(set.id) ?? set }
}

/** The root's fill utilities in rendered markup. */
const rootFill = (html: string) => rootClasses(html).filter((name) => name.startsWith('bg-'))

const variantProperty = (name: string, options: string[]) => ({
  id: name.toLowerCase(),
  name,
  type: 'VARIANT' as const,
  defaultValue: options[0] ?? '',
  variantOptions: options
})

/**
 * The utility Tailwind styling writes for a declaration Tailwind Variants writes by its
 * property, such as `hidden` for `[display:none]`, so the two compare.
 */
function utilityOf(name: string): string {
  const match = /^(.*:)?\[([a-z-]+):(.+)\]$/.exec(name)
  if (!match) return name
  const [, prefix = '', property, value] = match
  return `${prefix}${twirl(`${property}: ${value.replaceAll('_', ' ')}`)}`
}

/** The classes of each element in rendered markup, in order. */
const classLists = (html: string) =>
  [...html.matchAll(/class="([^"]*)"/g)].map((match) => match[1].split(' ').sort())

/** The root element's classes in rendered markup. */
const rootClasses = (html: string) => classLists(html)[0] ?? []

afterAll(() => Promise.all([sfc.removeApp(), tsx.removeApp()]))

describe('generated Vue components styled with Tailwind', () => {
  test('carry their states as variants in place of a style block', async () => {
    const { files, component } = await sfc.generate(switchSet(), 'tailwind')
    const source = fileText(files, 'Switch.vue')

    expect(source).not.toContain('<style')
    expect(source).toMatch(
      /<SwitchRoot class="group\/switch [^"]*data-\[state=checked\]:bg-\[#4F45E6\]/
    )
    expect(source).toContain('group-data-[state=checked]/switch:left-5')
    const on = await sfc.render(component, { checked: true })
    expect(on).toContain('data-state="checked"')
    expect(on).toMatch(/class="group\/switch [^"]*"/)
  })

  test('play a shader behind the layer, placed by utilities', async () => {
    const { files } = await sfc.generate(shaderHeroSet(), 'tailwind')

    expect(fileText(files, 'Hero.vue')).toMatch(
      /<Shader[^>]* class="pointer-events-none absolute inset-0 -z-10 rounded-\[inherit\] \[corner-shape:inherit\]"/
    )
  })
})

describe('generated React components styled with Tailwind', () => {
  test('carry their states as variants in place of a CSS module, and type-check', async () => {
    const { files, component, folder } = await tsx.generate(switchSet(), 'tailwind')
    const source = fileText(files, 'Switch.tsx')

    expect(files.map((file) => file.path).sort()).toEqual(['Switch.stories.ts', 'Switch.tsx'])
    expect(await tsx.typeErrors(folder, 'Switch')).toEqual([])
    expect(source).not.toContain('styles')
    // The root names its group, which the thumb's checked look keys on.
    expect(source).toMatch(/"group\/switch [^"]*data-\[state=checked\]:bg-\[#4F45E6\]/)
    expect(source).toContain('group-data-[state=checked]/switch:left-5')
    const on = tsx.render(component, { defaultChecked: true })
    expect(on).toContain('data-state="checked"')
    expect(on).toMatch(/class="group\/switch [^"]*"/)
    // A class the caller passes joins the utilities rather than replacing them.
    expect(tsx.render(component, { className: 'custom' })).toMatch(
      /class="group\/switch [^"]* custom"/
    )
  })

  test('play a shader behind the layer, placed by utilities', async () => {
    const { files, folder } = await tsx.generate(shaderHeroSet(), 'tailwind')
    const source = fileText(files, 'Hero.tsx')

    expect(await tsx.typeErrors(folder, 'Hero')).toEqual([])
    expect(source).toContain(
      '<ShaderCanvas className="pointer-events-none absolute inset-0 -z-10 rounded-[inherit] [corner-shape:inherit]" disableTelemetry>'
    )
    // The layer holds the shader in its own stacking context.
    expect(source).toMatch(/"group\/hero relative [^"]*\bisolate\b/)
  })
})

describe('components styled with Tailwind Variants', () => {
  test('a variant prop chooses its utilities from the slots of one tv() call', async () => {
    const { files, component } = await sfc.generate(plainBadgeSet(), 'tailwind-variants')
    const source = fileText(files, 'Badge.vue')
    expect(source).toContain("import { tv } from 'tailwind-variants'")
    expect(source).toContain('const badgeVariants = tv({')
    expect(source).toContain(
      "variants: { tone: { Neutral: {}, Danger: { root: 'bg-[#4F45E6]' } } }"
    )
    expect(source).toContain('const ui = computed(() => badgeVariants({ tone: props.tone }))')
    expect(source).toContain(':class="ui.root()"')
    expect(source).not.toContain('<style')
    // No utility is behind the prop's `data-*` variant any more, though the attribute stays.
    expect(source).not.toContain('data-[tone')
    expect(source).toContain(':data-tone="tone"')

    expect(rootClasses(await sfc.render(component))).toContain('bg-[#CCD6E0]')
    const danger = rootClasses(await sfc.render(component, { tone: 'Danger' }))
    expect(danger).toContain('bg-[#4F45E6]')
    expect(danger).not.toContain('bg-[#CCD6E0]')
  })

  test('in React, the caller’s className is merged into the root slot', async () => {
    const { files, component, folder } = await tsx.generate(plainBadgeSet(), 'tailwind-variants')
    const source = fileText(files, 'Badge.tsx')
    expect(source).toContain('const ui = badgeVariants({ tone });')
    expect(source).toContain('className={ui.root({ className: props.className })}')
    expect(files.map((file) => file.path)).not.toContain('Badge.module.css')
    expect(await tsx.typeErrors(folder, 'Badge')).toEqual([])

    const root = rootClasses(tsx.render(component, { tone: 'Danger', className: 'bg-red-500' }))
    // Tailwind Variants keeps the caller's fill over the design's, rather than both.
    expect(root).toContain('bg-red-500')
    expect(root).not.toContain('bg-[#4F45E6]')
  })

  test('a look drawn for several props at once is a compound variant', async () => {
    const { files, component } = await sfc.generate(chipSet(), 'tailwind-variants')
    const source = fileText(files, 'Chip.vue')
    expect(source).toContain('compoundVariants')
    expect(source).toMatch(/size: 'Large',\s*tone: 'Danger',\s*class: \{ root: 'bg-\[#DB2626\]' \}/)

    const fill = async (props: Record<string, string>) =>
      rootClasses(await sfc.render(component, props)).filter((name) => name.startsWith('bg-'))
    expect(await fill({})).toEqual(['bg-[#CCD6E0]'])
    expect(await fill({ tone: 'Danger' })).toEqual(['bg-[#4F45E6]'])
    expect(await fill({ size: 'Large', tone: 'Danger' })).toEqual(['bg-[#DB2626]'])

    const react = await tsx.generate(chipSet(), 'tailwind-variants')
    expect(await tsx.typeErrors(react.folder, 'Chip')).toEqual([])
    const reactFill = rootClasses(tsx.render(react.component, { size: 'Large', tone: 'Danger' }))
    expect(reactFill.filter((name) => name.startsWith('bg-'))).toEqual(['bg-[#DB2626]'])
  })

  test('a value overriding what the merge cannot set it against keeps its prop variant', async () => {
    const { files, component } = await sfc.generate(chipSet(), 'tailwind-variants')
    // The merge keeps both `hidden` and `[display:revert]`, and Tailwind writes the second first,
    // so the large badge shows only by being the more specific rule, as in a stylesheet.
    expect(fileText(files, 'Chip.vue')).toContain(
      "badge: 'group-data-[size=Large]/chip:[display:revert]'"
    )
    const large = await sfc.render(component, { size: 'Large' })
    expect(large).toContain('data-size="Large"')
    expect(classLists(large)[1]).toContain('group-data-[size=Large]/chip:[display:revert]')
  })

  test('a compound of more props applies after one of fewer, as the more specific rule', async () => {
    const strong = { size: 'Large', tone: 'Danger' }
    const { files, component } = await sfc.generate(outlinedChipSet(), 'tailwind-variants')
    expect(rootFill(await sfc.render(component, strong))).toEqual(['bg-[#DB2626]'])
    expect(rootFill(await sfc.render(component, { ...strong, outlined: 'true' }))).toEqual([
      'bg-[#B8C4D6]'
    ])
    const source = fileText(files, 'Chip.vue')
    expect(source.indexOf('outlined: true')).toBeGreaterThan(source.indexOf("tone: 'Danger'"))
  })

  test('true and false options are the booleans Tailwind Variants types them as', async () => {
    const { files, component, folder } = await tsx.generate(outlinedChipSet(), 'tailwind-variants')
    const source = fileText(files, 'Chip.tsx')
    expect(source).toContain('defaultVariants: { size: "Small", tone: "Neutral", outlined: false }')
    expect(source).toContain('outlined: outlined === "true"')
    expect(await tsx.typeErrors(folder, 'Chip')).toEqual([])
    const props = { size: 'Large', tone: 'Danger', outlined: 'true' }
    expect(rootFill(tsx.render(component, props))).toEqual(['bg-[#B8C4D6]'])
  })

  test('the tv import keeps apart from a prop named tv', async () => {
    const { files, component } = await sfc.generate(outlinedChipSet(), 'tailwind-variants')
    const source = fileText(files, 'Chip.vue')
    expect(source).toContain("import { tv as tv2 } from 'tailwind-variants'")
    expect(source).toContain('const chipVariants = tv2({')
    expect(await sfc.render(component, { tv: 'Hello' })).toContain('Hello')
  })

  test('states the library sets stay Tailwind variants inside the slot a prop chooses', async () => {
    const { files, component } = await sfc.generate(sizedPopoverSet(), 'tailwind-variants')
    const source = fileText(files, 'Popover.vue')
    expect(source).toContain("Large: { trigger: 'data-[state=open]:bg-[#DB2626]' }")
    const trigger = (html: string) =>
      classLists(html).find((names) => names.includes('data-[state=open]:bg-[#DB2626]')) ??
      classLists(html).find((names) => names.includes('data-[state=open]:bg-[#4F45E6]'))
    const large = trigger(await sfc.render(component, { open: true, size: 'Large' }))
    expect(large).toContain('data-[state=open]:bg-[#DB2626]')
    expect(large).not.toContain('data-[state=open]:bg-[#4F45E6]')
  })

  test.each([
    ['button', buttonSet],
    ['switch', switchSet],
    ['text field', textFieldSet],
    ['tabs', tabsComponent],
    ['badge', plainBadgeSet],
    ['chip', chipSet]
  ])('at its default props, a %s draws the utilities Tailwind styling gives it', async (_, set) => {
    const plain = await sfc.generate(set(), 'tailwind')
    const variants = await sfc.generate(set(), 'tailwind-variants')
    // Utilities behind a prop's `data-*` variant are the ones tv() chooses instead; `state` is
    // the one Reka sets.
    const tested = (name: string) => /data-\[(?!state=)[\w-]+=/.test(name)
    const written = classLists(await sfc.render(variants.component)).map((names) =>
      names.map(utilityOf).sort()
    )
    expect(written).toEqual(
      classLists(await sfc.render(plain.component)).map((names) =>
        names.filter((name) => !tested(name))
      )
    )
  })

  test('HTML has no props to choose by, so it takes plain Tailwind utilities', async () => {
    const { graph, set } = plainBadgeSet()
    const plain = await layerMarkup(graph, [set.id], { styling: 'tailwind' })
    expect(await layerMarkup(graph, [set.id], { styling: 'tailwind-variants' })).toEqual(plain)
  })
})
