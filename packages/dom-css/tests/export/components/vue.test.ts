import { afterAll, describe, expect, test } from 'bun:test'

import {
  buttonSet,
  collapsibleSet,
  invalidCheckboxSet,
  labelledButtonSet,
  settingsSectionSet,
  switchSet
} from '#dom-css-tests/behaviours/fixtures/controls'
import {
  numberFieldComponent,
  progressComponent,
  sliderComponent,
  textareaComponent,
  textFieldSet
} from '#dom-css-tests/behaviours/fixtures/fields'
import {
  accordionComponent,
  radioGroupComponent,
  tabsComponent,
  tabsOfTabSets,
  toggleGroupComponent
} from '#dom-css-tests/behaviours/fixtures/groups'
import {
  booleanPopoverSet,
  dialogSet,
  placedPopoverSet,
  popoverSet,
  selectSet,
  sizedPopoverSet,
  titledDialogSet,
  tooltipSet
} from '#dom-css-tests/behaviours/fixtures/overlays'
import { plainBadgeSet } from '#dom-css-tests/behaviours/fixtures/plain'
import { withBlendedShadow } from '#dom-css-tests/behaviours/fixtures/sets'
import { generate, removeApp, render, withoutComments } from '#dom-css-tests/export/components/sfc'
import { shaderBackdropSet, shaderHeroSet } from '#dom-css-tests/export/components/shader-fixtures'
import { exportStorybook } from '#dom-css/index'
import { createSSRApp, h, type Component } from 'vue'
import { renderToString } from 'vue/server-renderer'

import { emptyBehaviour } from '@open-pencil/scene-graph/behaviours'
import { componentSet } from '@open-pencil/test-support/component-sets'
import { cssRules, fileText } from '@open-pencil/test-support/dom-css'

afterAll(removeApp)

describe('generated Vue components', () => {
  test('a switch is a Reka switch whose state follows its model', async () => {
    const { files, component } = await generate(switchSet())
    expect(files.map((file) => file.path).sort()).toEqual(['Switch.stories.ts', 'Switch.vue'])
    const off = await render(component)
    expect(off).toContain('role="switch"')
    expect(off).toContain('data-state="unchecked"')
    expect(off).toMatch(/class="switch"/)
    const on = await render(component, { checked: true })
    expect(on).toContain('data-state="checked"')
    expect(on).toContain('aria-checked="true"')
    expect(await render(component, { disabled: true })).toContain('data-disabled')
  })

  test('a collapsible shows its content when open', async () => {
    const { component } = await generate(collapsibleSet())
    const content = (html: string) => /<div class="disclosure__content"[^>]*>/.exec(html)?.[0] ?? ''
    // Reka keeps closed content in the document, hidden; the state styles key on the root.
    const closed = await render(component)
    expect(content(closed)).toContain(' hidden ')
    const open = await render(component, { open: true })
    expect(open).toMatch(/^<div data-state="open" class="disclosure"/)
    expect(content(open)).not.toContain(' hidden ')
  })

  test('an overlay is the design element inside the Reka root, its trigger the button it holds', async () => {
    const { component } = await generate(popoverSet())
    const trigger = (html: string) => /<button[^>]*>/.exec(html)?.[0] ?? ''
    // Reka's root renders no element, so the design's root takes the caller's attributes.
    const closed = withoutComments(await render(component, { id: 'details' }))
    expect(closed).toMatch(/^<div class="popover" id="details"/)
    // The button is the trigger, which takes focus back when the content closes.
    expect(trigger(closed)).toContain('aria-expanded="false"')
    expect(closed).toMatch(/<div class="popover__trigger"><button/)
    expect(closed.match(/<button/g)).toHaveLength(1)
    const open = await render(component, { open: true })
    expect(trigger(open)).toContain('aria-expanded="true"')
    expect(trigger(open)).toContain('data-state="open"')
  })

  test("a trigger holding no button is one itself, its open look kept for each prop's value", async () => {
    const { files, component } = await generate(sizedPopoverSet())
    const source = fileText(files, 'Popover.vue')
    expect(source).toMatch(
      /<PopoverTrigger :as-child="true">\s*<button type="button" class="popover__trigger">/
    )
    const css = cssRules(source.slice(source.indexOf('<style')))
    // A native button, so Enter and Space open the popover, drawn as the frame was.
    const button = css.get('.popover .popover__trigger')
    expect(button).toMatchObject({ border: 'none', background: 'none', display: 'block' })
    expect(css.get('.popover .popover__trigger[data-state="open"]')).toMatchObject({
      'background-color': '#4F45E6'
    })
    // A look drawn for one size and open tests the size on the root, and the state on the trigger.
    expect(
      css.get('.popover[data-size="Large"] .popover__trigger[data-state="open"]')
    ).toMatchObject({ 'background-color': '#DB2626' })
    const open = await render(component, { open: true, size: 'Large' })
    expect(/<button[^>]*popover__trigger[^>]*>/.exec(open)?.[0]).toContain('data-state="open"')
  })

  test('the content opens where the variant prop that moves it draws it', async () => {
    const { files } = await generate(placedPopoverSet())
    expect(fileText(files, 'Popover.vue')).toContain(
      `:side="placement === 'Below' ? 'bottom' : 'top'" :side-offset="8" align="start"`
    )
  })

  test('an overlay opens its content in a portal, placed by Reka where the design draws it', async () => {
    const { files } = await generate(popoverSet())
    const source = fileText(files, 'Popover.vue')
    expect(source).toMatch(
      /<PopoverPortal>\s*<PopoverContent class="popover__content" side="bottom" :side-offset="8" align="start">/
    )
    // Outside the root in a portal, the content is styled from itself, and shown whenever open.
    const content = cssRules(source.slice(source.indexOf('<style'))).get('.popover__content')
    expect(content).toMatchObject({ width: '160px', position: 'relative' })
    expect(content).not.toHaveProperty('top')
    expect(content).not.toHaveProperty('display')
    expect(source).not.toContain('popover__place')
    expect(
      fileText(await exportStorybook(tooltipSet().graph, { framework: 'vue' }), 'Tooltip.vue')
    ).toMatch(/<TooltipProvider>\s*<TooltipRoot v-model:open="open">/)
  })

  test('a boolean property that opens the overlay is its open model, not a gate on the content', async () => {
    const source = fileText((await generate(booleanPopoverSet())).files, 'Popover.vue')
    expect(source).toContain('<PopoverRoot v-model:open="open">')
    // Reka mounts the content while open, so no prop of its own hides it then.
    expect(source).toMatch(/<PopoverContent class="popover__content" :data-size="size">/)
    expect(source).not.toContain('v-if')
  })

  test('a dialog opens its content in a portal the app places', async () => {
    const { files, component } = await generate(dialogSet())
    const source = fileText(files, 'Dialog.vue')
    expect(source).toMatch(/<DialogPortal>\s*<DialogContent class="dialog__content">/)
    expect(await render(component, { open: true })).toContain('aria-expanded="true"')
  })

  test("a dialog's title and description name it, as the design's own elements", async () => {
    const source = fileText((await generate(titledDialogSet())).files, 'Dialog.vue')
    expect(source).toMatch(
      /<DialogTitle :as-child="true">\s*<div class="dialog__title">\s*<span class="dialog__words">Edit profile<\/span>/
    )
    expect(source).toMatch(
      /<DialogDescription :as-child="true">\s*<div class="dialog__description">/
    )
  })

  test('a select shows its value in its trigger, the placeholder until one is chosen', async () => {
    const { files, component } = await generate(selectSet())
    const html = withoutComments(await render(component))
    expect(html).toContain('role="combobox"')
    expect(html).toMatch(/<span [^>]*class="select__value"[^>]*>Pick a fruit<\/span>/)
    const source = fileText(files, 'Select.vue')
    expect(source).toContain('<SelectRoot v-model:open="open" v-model="value">')
    expect(source).toMatch(/<SelectContent [^>]*position="popper" side="bottom" :side-offset="4"/)
    // Each item of the viewport stands for the words it reads, which the trigger shows once chosen.
    expect(source).toMatch(/<SelectViewport class="select__viewport">\s*<SelectItem /)
    expect(source).toMatch(
      /<SelectItem class="select__banana" value="Banana">\s*<SelectItemText :as-child="true">\s*<span class="select__words-2">Banana<\/span>\s*<\/SelectItemText>/
    )
    // Without a viewport, which Reka leaves optional, the content lists the items itself.
    const flat = fileText((await generate(selectSet({ viewport: false }))).files, 'Select.vue')
    expect(flat).toMatch(/<SelectContent [^>]*>\s*<SelectItem class="select__apple" value="Apple">/)
  })

  test("a select's value shows in every state, though a state draws it in another layer", async () => {
    const source = fileText((await generate(selectSet({ relabel: true }))).files, 'Select.vue')
    const css = cssRules(source.slice(source.indexOf('<style')))
    const value = [...css].filter(([selector]) => selector.includes('select__value'))
    expect(value.length).toBeGreaterThan(0)
    for (const [, style] of value) expect(style).not.toHaveProperty('display')
  })

  test('a text property is a prop the bound layer draws, the design value by default', async () => {
    const { component, stories } = await generate(labelledButtonSet())
    expect(await render(component)).toMatch(/>Save</)
    const sent = await render(component, { label: 'Send <now>' })
    expect(sent).toMatch(/>Send &lt;now&gt;</)
    expect(sent).not.toContain('Save')
    const meta = stories.default as {
      args: Record<string, unknown>
      argTypes: Record<string, unknown>
    }
    expect(meta.args).toMatchObject({ label: 'Save' })
    expect(meta.argTypes).toMatchObject({ label: { control: 'text' } })
  })

  test('an instance of another generated component uses it, even in open-only content, and an icon uses Iconify', async () => {
    const { files, component } = await generate(settingsSectionSet())
    const source = String(files.find((file) => file.path === 'Section.vue')?.content)
    expect(source).toContain(`import Switch from './Switch.vue'`)
    expect(source).toContain('@iconify/vue')
    const html = await render(component, { open: true })
    // The switch is the generated one, drawn on as the design places it, and only once.
    expect(html.match(/role="switch"/g)?.length).toBe(1)
    expect(html).toContain('data-state="checked"')
  })

  test('tabs show the panel of the chosen tab, by the slug of its label', async () => {
    const { component } = await generate(tabsComponent())
    const first = await render(component)
    expect(first).toContain('role="tablist"')
    expect(first).toContain('Account settings')
    expect(first).not.toContain('Password settings')
    const second = await render(component, { value: 'password' })
    expect(second).toContain('Password settings')
    expect(second).not.toContain('Account settings')
  })

  test('tabs drawn as Tab instances take the selected look when active and keep a disabled tab disabled', async () => {
    const { files, component } = await generate(tabsOfTabSets())
    const html = await render(component)
    const trigger = (name: string) =>
      new RegExp(`<button class="settings__${name}"[^>]*>`).exec(html)?.[0] ?? ''
    expect(trigger('account')).toContain('data-state="active"')
    expect(trigger('billing')).toContain('data-disabled')
    expect(trigger('password')).not.toContain('data-disabled')
    const css = cssRules(String(files.find((file) => file.path === 'Settings.vue')?.content))
    expect(css.get('.settings .settings__password[data-state="active"]')).toEqual(
      css.get('.settings .settings__account[data-state="active"]')
    )
  })

  test('a radio group writes an item component and chooses among its labelled items', async () => {
    const { files, component } = await generate(radioGroupComponent())
    expect(files.map((file) => file.path)).toContain('PlanItem.vue')
    const checked = (html: string) =>
      [...html.matchAll(/<button[^>]*role="radio"[^>]*>/g)].map((tag) =>
        tag[0].includes('aria-checked="true"')
      )
    // The design draws the second item chosen.
    const drawn = await render(component)
    expect(checked(drawn)).toEqual([false, true, false])
    expect(drawn).toContain('Team')
    expect(checked(await render(component, { value: 'team' }))).toEqual([false, false, true])
  })

  test('an item takes the words its label property assigns, before its layer is synced', async () => {
    const fixture = radioGroupComponent()
    const { graph } = fixture
    const [items] = graph.getChildren(fixture.set.id)
    const last = graph.getChildren(items?.id ?? '').at(-1)
    if (!last) throw new Error('Expected the last item')
    graph.updateNode(last.id, {
      componentPropertyAssignments: { ...last.componentPropertyAssignments, label: 'Scale' }
    })
    const { component } = await generate(fixture)
    expect(await render(component, { value: 'scale' })).toContain('Scale')
  })

  test('an item without its label assigned shows the words its layer reads', async () => {
    const fixture = radioGroupComponent()
    const { graph } = fixture
    const [items] = graph.getChildren(fixture.set.id)
    const last = graph.getChildren(items?.id ?? '').at(-1)
    const label = graph.getChildren(last?.id ?? '').find((layer) => layer.type === 'TEXT')
    if (!last || !label) throw new Error('Expected the item to show its label')
    graph.updateNode(last.id, { componentPropertyAssignments: {} })
    graph.updateNode(label.id, { text: 'Enterprise' })

    const { component } = await generate(fixture)
    const html = await render(component, { value: 'enterprise' })
    expect(html).toContain('Enterprise')
    expect(html).not.toContain('Team')
    expect(html).toMatch(
      /<button[^>]*aria-checked="true"[^>]*value="enterprise"|value="enterprise"[^>]*aria-checked="true"/
    )
  })

  test("a group's item component is named apart from another component's file", async () => {
    const fixture = radioGroupComponent()
    const page = fixture.graph.getPages()[0].id
    fixture.graph.createNode('COMPONENT', page, { name: 'PlanItem' })
    const files = await exportStorybook(fixture.graph, { framework: 'vue' })
    const paths = files.map((file) => file.path)
    expect(paths).toContain('PlanItem.stories.ts')
    expect(paths).toContain('PlanItem2.vue')
    expect(String(files.find((file) => file.path === 'Plan.vue')?.content)).toContain(
      `import PlanItem2 from './PlanItem2.vue'`
    )
  })

  test("a toggle group's items are the group's item, not the standalone toggle", async () => {
    const { files, component } = await generate(toggleGroupComponent())
    const group = String(files.find((file) => file.path === 'Plan.vue')?.content)
    expect(group).toContain('PlanItem')
    expect(group).not.toMatch(/import \{? ?Toggle\b/)
    const html = await render(component)
    expect([...html.matchAll(/data-state="(on|off)"/g)].map((match) => match[1])).toEqual([
      'on',
      'off'
    ])
  })

  test('an accordion opens the item it is given and starts with none', async () => {
    const { component } = await generate(accordionComponent())
    const states = (html: string) =>
      [...html.matchAll(/<button[^>]*aria-expanded="(true|false)"/g)].map((match) => match[1])
    expect(states(await render(component))).toEqual(['false', 'false'])
    expect(states(await render(component, { value: 'usage' }))).toEqual(['false', 'true'])
    // The heading around each trigger keeps its level but not its own margins.
    expect(await render(component)).toMatch(/<h3[^>]*style="margin:0;font:inherit;?"/)
  })

  test('an accordion item’s header part is the heading its trigger is in', async () => {
    const { component } = await generate(accordionComponent({ header: 'part' }))
    const html = await render(component)
    // One heading per item, the row the design draws, holding the trigger itself.
    expect(html.match(/<h3/g)).toHaveLength(2)
    expect(html).toMatch(/<h3[^>]*style="margin:0;font:inherit;?"[^>]*class="disclosure__header"/)
  })

  test('a button sets its other variant properties as data attributes', async () => {
    const { component } = await generate(buttonSet())
    const large = await render(component, { size: 'Large' })
    expect(large).toMatch(/^<button[^>]*type="button"/)
    expect(large).toContain('data-size="Large"')
  })
})

/** The rules of a single-file component's scoped stylesheet, by selector. */
const styleOf = (files: { path: string; content: string | Uint8Array }[], path: string) =>
  cssRules(
    /<style scoped>([\s\S]*)<\/style>/.exec(
      String(files.find((file) => file.path === path)?.content)
    )?.[1] ?? ''
  )

describe('generated Vue plain components', () => {
  test('take variant, text, and boolean properties as props, and slots as slots', async () => {
    const { component } = await generate(plainBadgeSet())
    const rest = await render(component)
    expect(rest).toContain('data-tone="Neutral"')
    expect(rest).toContain('New')
    // The icon the design hides at rest shows only while its boolean is on.
    expect(rest).not.toContain('badge__dot')
    expect(await render(component, { icon: true })).toContain('badge__dot')
    expect(await render(component, { tone: 'Danger', label: 'Hot' })).toMatch(
      /data-tone="Danger"[\s\S]*Hot/
    )
    // A slot shows the design's content unless the caller passes its own.
    expect(rest).toContain('Note')
    const filled = await renderToString(
      createSSRApp({ render: () => h(component, {}, { extra: () => h('b', 'Custom') }) })
    )
    expect(filled).toContain('<b>Custom</b>')
    expect(filled).not.toContain('Note')
  })
})

describe('generated Vue shader fills', () => {
  test('play the shader behind the layer, with telemetry off', async () => {
    const { files, component } = await generate(shaderHeroSet())
    const source = fileText(files, 'Hero.vue')

    expect(source).toMatch(
      /import \{\s*Shader as ShaderCanvas,\s*Aurora as ShaderAurora,\s*FilmGrain as ShaderFilmGrain\s*\} from ["']shaders\/vue["']/
    )
    expect(source).toContain('<ShaderCanvas class="hero-shader" :disable-telemetry="true">')
    expect(source).toMatch(/<ShaderAurora[^>]*color-a="#ff3300"[^>]*:curtain-count="2"/)
    expect(source).toContain(':center="({ x: 0.5, y: 0 })"')
    const styles = [...cssRules(source.slice(source.indexOf('<style'))).values()]
    expect(styles).toContainEqual(expect.objectContaining({ isolation: 'isolate' }))
    // The shader comes first, so the title draws over it.
    const html = await render(component)
    expect(html.indexOf('hero-shader')).toBeLessThan(html.indexOf('Northern lights'))
  })
})

describe('generated Vue shader backdrops', () => {
  test('a layer with nothing in it plays its shader, not an image of it', async () => {
    const { files } = await generate(shaderBackdropSet())
    const source = fileText(files, 'Card.vue')

    expect(source).not.toContain('<img')
    expect(source).not.toContain('data:image')
    expect(source).toContain('<ShaderCanvas')
  })
})

describe('generated Vue form controls', () => {
  test('a slider binds one number within its range, the thumb and range placed by Reka', async () => {
    const { files, component } = await generate(sliderComponent())
    // Reka shows its thumb once mounted; its range already reaches the value on the server.
    const range = (html: string) => /style="([^"]*)" class="volume__range"/.exec(html)?.[1]
    expect(range(await render(component))).toBe('left:0%;right:40%;')
    expect(range(await render(component, { value: 25 }))).toBe('left:0%;right:75%;')
    expect(await render(component)).toContain('aria-valuemax="100"')
    const css = styleOf(files, 'Volume.vue')
    // Reka sets where they are from the value, so the place the design draws them at goes.
    expect(css.get('.volume .volume__thumb')?.left).toBeUndefined()
    expect(css.get('.volume .volume__range')?.width).toBeUndefined()
    // Its root is a span, which lays out as the block the design draws.
    expect(css.get('.volume')?.display).toBe('block')
    expect(css.get('.volume .volume__thumb')?.['box-sizing']).toBe('border-box')
  })

  test('a slider thumb keeps its offset across the track, which Reka does not set', async () => {
    const slider = sliderComponent()
    const thumb = [...slider.graph.getAllNodes()].find(({ name }) => name === 'Thumb')
    if (thumb) slider.graph.updateNode(thumb.id, { y: -4 })
    const css = styleOf((await generate(slider)).files, 'Volume.vue')
    expect(css.get('.volume .volume__thumb')).toMatchObject({ position: 'absolute', top: '-4px' })
  })

  test("a progress bar's indicator reaches the value's share of its range", async () => {
    const { component } = await generate(progressComponent())
    expect(await render(component)).toMatch(
      /class="upload__indicator"[^>]*style="width:25%;"|style="width:25%;"[^>]*class="upload__indicator"/
    )
    expect(await render(component, { value: 150 })).toContain('width:75%;')
    // A value past the end fills the indicator, and no further.
    expect(await render(component, { value: 500 })).toContain('width:100%')
  })

  test('a number field shows its value in its input, and its root hugs it', async () => {
    const { files, component } = await generate(numberFieldComponent())
    expect(await render(component)).toMatch(/<input[^>]*value="2"/)
    expect(await render(component, { value: 7 })).toMatch(/<input[^>]*value="7"/)
    expect(styleOf(files, 'Quantity.vue').get('.quantity')?.width).toBe('fit-content')
  })

  test('a text field starts empty with its placeholder, and looks filled while it has words', async () => {
    const { files, component } = await generate(textFieldSet())
    const html = await render(component)
    expect(html).toMatch(/<input[^>]*placeholder="Email"/)
    expect(html).not.toContain('ada@example.com')
    expect(await render(component, { value: 'grace@example.com' })).toContain(
      'value="grace@example.com"'
    )
    const css = styleOf(files, 'Email.vue')
    const input = [...css].find(([selector]) => /^\.email \.email__value[^:]*$/.test(selector))?.[1]
    const placeholder = [...css].find(([selector]) => selector.endsWith('::placeholder'))?.[1]
    // Typed words take the filled look; the empty look is the placeholder's.
    expect(input?.color).toBe('#121726')
    expect(placeholder?.color).toBe('#9CA3B0')
  })

  // As the React field spreads its props on the input and gives its root the caller's className.
  test("a field's input takes the caller's attributes, and its root the caller's class", async () => {
    for (const fixture of [textFieldSet(), textFieldSet({ invalid: true }), textareaComponent()]) {
      const { component } = await generate(fixture)
      const html = await render(component, {
        name: 'email',
        required: true,
        placeholder: 'you@example.com',
        'aria-invalid': 'true',
        class: 'wide'
      })
      const root = /^<div[^>]*>/.exec(html)?.[0] ?? ''
      const input = /<(?:input|textarea)[^>]*>/.exec(html)?.[0] ?? ''
      expect(root).toContain('wide')
      expect(root).not.toContain('name=')
      expect(root).not.toContain('aria-invalid')
      expect(input).toContain('name="email"')
      expect(input).toContain('required')
      expect(input).toContain('aria-invalid="true"')
      expect(input).not.toContain('wide')
      if (fixture.set.name === 'Email') expect(input).toContain('placeholder="you@example.com"')
    }
  })

  test('a field with no text bound yet draws no input, and its root takes the attributes', async () => {
    const fixture = componentSet(
      'Message',
      { Size: ['Default'] },
      emptyBehaviour('textarea'),
      (graph, variant) => {
        graph.createNode('TEXT', variant, { name: 'Hint', text: 'Tell us more' })
      }
    )
    const { files, component } = await generate(fixture)
    expect(fileText(files, 'Message.vue')).not.toContain('inheritAttrs')
    const html = await render(component, { 'data-testid': 'message', class: 'wide' })
    expect(html).toMatch(/^<div[^>]*data-testid="message"/)
    expect(html).toMatch(/^<div[^>]*class="[^"]*wide/)
  })

  test('a field whose input sits in a slot keeps its attributes on the root', async () => {
    const fixture = componentSet(
      'Message',
      { Size: ['Default'] },
      { ...emptyBehaviour('textarea'), texts: { value: { propertyId: 'message' } } },
      (graph, variant) => {
        const body = graph.createNode('FRAME', variant, {
          name: 'Body',
          width: 200,
          height: 60,
          componentPropertyReferences: [{ propertyId: 'body', field: 'SLOT_CONTENT' }]
        })
        graph.createNode('TEXT', body.id, {
          name: 'Value',
          text: 'Tell us more',
          componentPropertyReferences: [{ propertyId: 'message', field: 'TEXT' }]
        })
      }
    )
    fixture.graph.updateNode(fixture.set.id, {
      componentPropertyDefinitions: [
        ...fixture.set.componentPropertyDefinitions,
        { id: 'message', name: 'Message', type: 'TEXT', defaultValue: 'Tell us more' },
        { id: 'body', name: 'Body', type: 'SLOT', defaultValue: '' }
      ]
    })
    const { files, component } = await generate(fixture)
    const source = fileText(files, 'Message.vue')
    // The slot's own content replaces the input, so the attributes stay where Vue puts them.
    expect(source).toContain('<slot name="body">')
    expect(source).not.toContain('inheritAttrs')
    expect(await render(component, { 'data-testid': 'message' })).toMatch(
      /^<div[^>]*data-testid="message"/
    )
  })

  test('a textarea starts with its words', async () => {
    const { component } = await generate(textareaComponent())
    expect(await render(component)).toMatch(/<textarea[^>]*>Tell us more<\/textarea>/)
  })

  test('an invalid checkbox is marked for assistive technology and its styles', async () => {
    const { component, stories } = await generate(invalidCheckboxSet())
    const valid = await render(component)
    expect(valid).not.toContain('aria-invalid')
    expect(valid).not.toContain('data-invalid')
    const invalid = await render(component, { invalid: true })
    expect(invalid).toMatch(/<button[^>]*aria-invalid="true"[^>]*role="checkbox"/)
    expect(invalid).toContain('data-invalid="true"')
    expect(Object.keys(stories)).toContain('Invalid')
  })

  test("an invalid field marks its input, and its root for the field's styles", async () => {
    const { component } = await generate(textFieldSet({ invalid: true }))
    const html = await render(component, { invalid: true })
    expect(html).toMatch(/^<div[^>]*data-invalid="true"/)
    expect(html).toMatch(/<input[^>]*aria-invalid="true"/)
    expect(html.match(/aria-invalid/g)).toHaveLength(1)
    // An `aria-invalid` the caller sets reaches the input too, not just the root it falls to.
    const passed = await render(component, { 'aria-invalid': 'true' })
    expect(passed).toMatch(/<input[^>]*aria-invalid="true"/)
  })
})

describe('generated Vue components with a blended shadow on a part', () => {
  test('tabs still pair triggers and panels by their labels', async () => {
    for (const part of ['List', 'Panels']) {
      const { component } = await generate(withBlendedShadow(tabsComponent(), part))
      const second = await render(component, { value: 'password' })
      expect(second).toContain('Password settings')
      expect(second).not.toContain('Account settings')
      expect(second).toContain('aria-hidden="true"')
    }
  })

  test('a slot keeps its shadow when the caller fills it', async () => {
    const { component } = await generate(withBlendedShadow(plainBadgeSet(), 'Extra'))
    const filled = await renderToString(
      createSSRApp({ render: () => h(component, {}, { extra: () => h('b', 'Custom') }) })
    )
    expect(filled).toMatch(/aria-hidden="true"[\s\S]*<b>Custom<\/b>/)
    expect(filled).toContain('class="badge__extra-shadow"')
  })
})

describe('generated Vue stories', () => {
  test('show each state and operate the control', async () => {
    const { component, stories } = await generate(switchSet())
    const meta = stories.default as { component: Component; args: Record<string, unknown> }
    expect(meta.component).toBe(component)
    expect(meta.args).toEqual({ checked: false, disabled: false })
    // A module lists its exports alphabetically, not in the order they're written.
    expect(Object.keys(stories).filter((key) => key !== 'default')).toEqual([
      'Checked',
      'Default',
      'Disabled'
    ])
    expect(stories.Checked?.args).toEqual({ checked: true })
    expect(typeof stories.Default?.play).toBe('function')
  })

  test('tag every state after Default, so Storybook can show one story per component', async () => {
    const { stories } = await generate(switchSet())
    const tags = (name: string) => (stories[name] as { tags?: string[] } | undefined)?.tags
    expect((stories.default as { tags: string[] }).tags).toContain('openpencil')
    expect(tags('Default')).toBeUndefined()
    expect(tags('Checked')).toEqual(['variant'])
    expect(tags('Disabled')).toEqual(['variant'])
  })
})
