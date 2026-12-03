import { describe, expect, test } from 'bun:test'

import { filledTriggerPopoverSet } from '#dom-css-tests/behaviours/fixtures/overlays'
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
