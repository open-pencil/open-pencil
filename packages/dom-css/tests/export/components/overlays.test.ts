import { describe, expect, test } from 'bun:test'

import {
  dialogSet,
  filledTriggerPopoverSet,
  menuSet,
  popoverSet,
  selectSet
} from '#dom-css-tests/behaviours/fixtures/overlays'
import { withBlendedShadow } from '#dom-css-tests/behaviours/fixtures/sets'
import { exportStorybook } from '#dom-css/index'

import { cssRules, fileText } from '@open-pencil/test-support/dom-css'

/** The open look a trigger frame draws around its button, tested on the button it holds. */
const OPEN_LOOK = '.popover .popover__trigger:has(.popover__button[data-state="open"])'

describe('an overlay trigger frame that draws an open look around its button', () => {
  test('in Vue, the button is the trigger and the frame stays a plain box', async () => {
    const files = await exportStorybook(filledTriggerPopoverSet().graph, { framework: 'vue' })
    const source = fileText(files, 'Popover.vue')
    // The only button is the one the Button component renders.
    expect(source).not.toContain('<button')
    expect(source).toMatch(
      /<div class="popover__trigger">\s*<PopoverTrigger :as-child="true">\s*<Button class="popover__button" \/>/
    )
    const css = cssRules(source.slice(source.indexOf('<style')))
    expect(css.get(OPEN_LOOK)).toMatchObject({ 'background-color': '#4F45E6' })
  })

  test('in React, the button is the trigger and the frame stays a plain box', async () => {
    const files = await exportStorybook(filledTriggerPopoverSet().graph, { framework: 'react' })
    const source = fileText(files, 'Popover.tsx')
    expect(source).toMatch(
      /<div className=\{styles.popover__trigger\}>\s*<PopoverPrimitive.Trigger asChild>\s*<Button className=\{styles.popover__button\}/
    )
    expect(source).not.toContain('<button')
    expect(cssRules(fileText(files, 'Popover.module.css')).get(OPEN_LOOK)).toMatchObject({
      'background-color': '#4F45E6'
    })
  })

  test('with Tailwind, the frame takes its open look while it holds an open trigger', async () => {
    const files = await exportStorybook(filledTriggerPopoverSet().graph, {
      framework: 'vue',
      styling: 'tailwind'
    })
    expect(fileText(files, 'Popover.vue')).toMatch(
      /<div class="[^"]*has-data-\[state=open\]:bg-\[#4F45E6\][^"]*">\s*<PopoverTrigger/
    )
  })
})

describe('overlay content that draws a blended drop shadow', () => {
  const PLAIN = '0px 2px 3.44px 0px rgba(0, 0, 0, 0.3)'

  test('in a popover, keeps the plain shadow, as the placed wrapper keeps any blend inside it', async () => {
    const graph = withBlendedShadow(popoverSet(), 'Content').graph
    const files = await exportStorybook(graph, { framework: 'react' })
    expect(fileText(files, 'Popover.tsx')).not.toContain('aria-hidden')
    expect(cssRules(fileText(files, 'Popover.module.css')).get('.popover__content')).toMatchObject({
      'box-shadow': PLAIN
    })
  })

  function popoverWithBadge(contentFills: 'filled' | 'unfilled') {
    const fixture = popoverSet()
    const { graph } = fixture
    for (const content of [...graph.getAllNodes()].filter((node) => node.name === 'Content')) {
      if (contentFills === 'unfilled') {
        graph.updateNode(content.id, { fills: [] })
      }
      const badge = graph.createNode('RECTANGLE', content.id, {
        name: 'Badge',
        width: 20,
        height: 20
      })
      graph.insertChildAt(badge.id, content.id, 0)
    }
    return withBlendedShadow(fixture, 'Badge').graph
  }

  test.each([
    ['blends', 'filled', true],
    ['keeps the plain shadow', 'unfilled', false]
  ] as const)(
    'in a popover, a first layer %s when the content is %s, the only paint under it in the wrapper',
    async (_, contentFills, carried) => {
      const files = await exportStorybook(popoverWithBadge(contentFills), { framework: 'react' })
      expect(fileText(files, 'Popover.tsx').includes('aria-hidden')).toBe(carried)
    }
  )

  test('in a dialog, which Radix leaves unwrapped, blends on a carrier', async () => {
    const graph = withBlendedShadow(dialogSet(), 'Content').graph
    const files = await exportStorybook(graph, { framework: 'vue' })
    const source = fileText(files, 'Dialog.vue')
    expect(source).toContain('aria-hidden="true"')
    expect(source).not.toContain('data-open-pencil-shadow')
  })
})

describe('an overlay trigger frame that draws a blended drop shadow around its button', () => {
  const shadowed = () => withBlendedShadow(filledTriggerPopoverSet(), 'Trigger').graph

  test('in Vue, the button is still the trigger, beside the shadow', async () => {
    const source = fileText(await exportStorybook(shadowed(), { framework: 'vue' }), 'Popover.vue')
    expect(source).not.toContain('<button')
    expect(source).toMatch(/aria-hidden="true"[^>]*\/>\s*<PopoverTrigger :as-child="true">/)
  })

  test('in React, the button is still the trigger, beside the shadow', async () => {
    const source = fileText(
      await exportStorybook(shadowed(), { framework: 'react' }),
      'Popover.tsx'
    )
    expect(source).not.toContain('<button')
    expect(source).toMatch(/aria-hidden="true"[^>]*\/>\s*<PopoverPrimitive.Trigger asChild>/)
  })
})

describe("a menu's or a select's groups, labels, and separators in Vue", () => {
  test("a menu's label, separators, and group are Reka's, its group's items still items", async () => {
    const source = fileText(
      await exportStorybook(menuSet().graph, { framework: 'vue' }),
      'Menu.vue'
    )
    expect(source).toMatch(/<DropdownMenuLabel class="menu__label">\s*<span[^>]*>My Account/)
    expect(source).toContain('<DropdownMenuSeparator class="menu__separator" />')
    expect(source).toMatch(
      /<DropdownMenuGroup class="menu__group">\s*<DropdownMenuItem class="menu__profile">/
    )
    expect(source.match(/<DropdownMenuItem /g)).toHaveLength(3)
  })

  test("a select's group holds its label and items; a label outside a group is a layer", async () => {
    const grouped = await exportStorybook(selectSet({ grouped: true }).graph, { framework: 'vue' })
    const source = fileText(grouped, 'Select.vue')
    expect(source).toMatch(
      /<SelectGroup class="select__group">\s*<SelectLabel class="select__label">[\s\S]*<SelectItem class="select__apple" value="Apple">/
    )
    // Radix's select label reads the group it names, so the one outside stays the design's.
    expect(source).toMatch(/<div class="select__heading">/)
  })
})
