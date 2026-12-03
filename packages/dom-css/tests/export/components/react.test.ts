import { afterAll, describe, expect, test } from 'bun:test'
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import {
  badgeToggleSet,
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
import { shaderBackdropSet, shaderHeroSet } from '#dom-css-tests/export/components/shader-fixtures'
import type { ComponentStyling } from '#dom-css/export'
import { exportStorybook } from '#dom-css/index'
import { createElement, type ComponentType } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import ts from 'typescript'

import { cssRules, fileText } from '@open-pencil/test-support/dom-css'

/** The packages generated code imports, linked so it resolves them as an app would. */
const APP_PACKAGES = [
  'react',
  'react-dom',
  'radix-ui',
  '@iconify/react',
  'shaders',
  'storybook',
  '@types/react'
]

const output = await mkdtemp(join(tmpdir(), 'open-pencil-react-'))
await mkdir(join(output, 'node_modules'))
await mkdir(join(output, 'node_modules', '@iconify'))
await mkdir(join(output, 'node_modules', '@types'))
for (const name of APP_PACKAGES)
  await symlink(
    dirname(Bun.resolveSync(`${name}/package.json`, import.meta.dir)),
    join(output, 'node_modules', name)
  )
afterAll(() => rm(output, { recursive: true, force: true }))

type Props = Record<string, unknown>

/** Exports a fixture's set to React stories and loads the component and stories it writes. */
async function generate(fixture: ReturnType<typeof switchSet>, styling?: ComponentStyling) {
  const files = await exportStorybook(fixture.graph, { framework: 'react', styling })
  const name = fixture.set.name
  // Bun caches a folder's listing once it imports from it, so each export gets its own.
  const folder = await mkdtemp(join(output, `${name}-`))
  for (const file of files) await writeFile(join(folder, file.path), file.content)
  const module: Record<string, ComponentType<Props>> = await import(join(folder, `${name}.tsx`))
  const stories: Record<string, { args?: Props; play?: unknown }> = await import(
    join(folder, `${name}.stories.ts`)
  )
  const component = module[name]
  if (!component) throw new Error(`${name}.tsx exports no ${name}`)
  return { files, component, stories, folder }
}

const CSS_MODULES =
  "declare module '*.module.css' { const styles: Record<string, string>; export default styles }"

/** A generated component's type errors, checked as an app's strict TypeScript would. */
async function typeErrors(folder: string, name: string): Promise<string[]> {
  await writeFile(join(folder, 'css-modules.d.ts'), CSS_MODULES)
  const program = ts.createProgram(
    [join(folder, `${name}.tsx`), join(folder, 'css-modules.d.ts')],
    {
      strict: true,
      noEmit: true,
      skipLibCheck: true,
      jsx: ts.JsxEmit.ReactJSX,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      target: ts.ScriptTarget.ES2022,
      types: []
    }
  )
  return ts
    .getPreEmitDiagnostics(program)
    .map((diagnostic) => ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n'))
}

const render = (component: ComponentType<Props>, props: Props = {}) =>
  renderToStaticMarkup(createElement(component, props))

describe('generated React plain components', () => {
  test('take variant, text, boolean, and slot properties as props, and type-check', async () => {
    const { component, folder } = await generate(plainBadgeSet())
    expect(await typeErrors(folder, 'Badge')).toEqual([])
    const rest = render(component)
    expect(rest).toContain('data-tone="Neutral"')
    // The icon the design hides at rest is an element only while its boolean is on.
    const elements = (html: string) => html.match(/<div/g)?.length
    expect(elements(rest)).toBe(2)
    expect(elements(render(component, { icon: true }))).toBe(3)
    expect(render(component, { tone: 'Danger', label: 'Hot' })).toMatch(
      /data-tone="Danger"[\s\S]*Hot/
    )
    // A slot shows the design's content unless the caller passes its own.
    expect(rest).toContain('Note')
    const filled = render(component, { extra: createElement('b', null, 'Custom') })
    expect(filled).toContain('<b>Custom</b>')
    expect(filled).not.toContain('Note')
  })
})

describe('generated React components styled with Tailwind', () => {
  test('carry their states as variants in place of a CSS module, and type-check', async () => {
    const { files, component, folder } = await generate(switchSet(), 'tailwind')
    const source = fileText(files, 'Switch.tsx')

    expect(files.map((file) => file.path).sort()).toEqual(['Switch.stories.ts', 'Switch.tsx'])
    expect(await typeErrors(folder, 'Switch')).toEqual([])
    expect(source).not.toContain('styles')
    // The root names its group, which the thumb's checked look keys on.
    expect(source).toMatch(/"group\/switch [^"]*data-\[state=checked\]:bg-\[#4F45E6\]/)
    expect(source).toContain('group-data-[state=checked]/switch:left-5')
    const on = render(component, { defaultChecked: true })
    expect(on).toContain('data-state="checked"')
    expect(on).toMatch(/class="group\/switch [^"]*"/)
    // A class the caller passes joins the utilities rather than replacing them.
    expect(render(component, { className: 'custom' })).toMatch(/class="group\/switch [^"]* custom"/)
  })

  test('play a shader behind the layer, placed by utilities', async () => {
    const { files, folder } = await generate(shaderHeroSet(), 'tailwind')
    const source = fileText(files, 'Hero.tsx')

    expect(await typeErrors(folder, 'Hero')).toEqual([])
    expect(source).toContain(
      '<ShaderCanvas className="pointer-events-none absolute inset-0 -z-10 rounded-[inherit]" disableTelemetry>'
    )
    // The layer holds the shader in its own stacking context.
    expect(source).toMatch(/"group\/hero relative [^"]*\bisolate\b/)
  })
})

describe('generated React shader fills', () => {
  test('play the shader behind the layer, with telemetry off, and type-check', async () => {
    const { files, folder } = await generate(shaderHeroSet())
    const source = fileText(files, 'Hero.tsx')
    const css = fileText(files, 'Hero.module.css')

    expect(await typeErrors(folder, 'Hero')).toEqual([])
    expect(source).toMatch(
      /import \{\s*Shader as ShaderCanvas,\s*Aurora as ShaderAurora,\s*FilmGrain as ShaderFilmGrain\s*\} from "shaders\/react"/
    )
    expect(source).toContain('<ShaderCanvas className={styles["hero-shader"]} disableTelemetry>')
    expect(source).toContain(
      '<ShaderAurora colorA="#ff3300" curtainCount={2} center={{ x: 0.5, y: 0 }} />'
    )
    // The shader comes first, so the title draws over it.
    expect(source.indexOf('<ShaderCanvas')).toBeLessThan(source.indexOf('Northern lights'))
    const styles = [...cssRules(css).values()]
    expect(styles).toContainEqual(expect.objectContaining({ isolation: 'isolate' }))
    expect(styles).toContainEqual(
      expect.objectContaining({ position: 'absolute', inset: '0', 'z-index': '-1' })
    )
  })
})

describe('generated React shader backdrops', () => {
  test('a layer with nothing in it plays its shader, not an image of it', async () => {
    const { files, folder } = await generate(shaderBackdropSet())
    const source = fileText(files, 'Card.tsx')

    expect(await typeErrors(folder, 'Card')).toEqual([])
    expect(source).not.toContain('<img')
    expect(source).not.toContain('data:image')
    expect(source).toContain('<ShaderCanvas')
  })
})

describe('generated React form controls', () => {
  test('import the types a number field with a slot uses, and type-check', async () => {
    const fixture = numberFieldComponent()
    const { graph, set } = fixture
    graph.updateNode(set.id, {
      componentPropertyDefinitions: [
        ...set.componentPropertyDefinitions,
        { id: 'hint', name: 'Hint', type: 'SLOT', defaultValue: '' }
      ]
    })
    const hint = graph.createNode('FRAME', set.id, {
      name: 'Hint',
      width: 20,
      height: 20,
      componentPropertyReferences: [{ propertyId: 'hint', field: 'SLOT_CONTENT' }]
    })
    graph.createNode('TEXT', hint.id, { name: 'Note', text: '?' })
    const { folder } = await generate(fixture)
    expect(await typeErrors(folder, 'Quantity')).toEqual([])
  })

  test('type-check against Radix and React', async () => {
    for (const fixture of [
      sliderComponent(),
      progressComponent(),
      numberFieldComponent(),
      textFieldSet(),
      textFieldSet({ invalid: true }),
      textareaComponent(),
      invalidCheckboxSet()
    ]) {
      const { folder } = await generate(fixture)
      expect(await typeErrors(folder, fixture.set.name)).toEqual([])
    }
  })

  test('an invalid checkbox is marked for assistive technology and its styles', async () => {
    const { component } = await generate(invalidCheckboxSet())
    const valid = render(component)
    expect(valid).not.toContain('aria-invalid')
    expect(valid).not.toContain('data-invalid')
    const invalid = render(component, { invalid: true })
    expect(invalid).toContain('aria-invalid="true"')
    expect(invalid).toContain('data-invalid="true"')
    // `invalid` is the component's own prop, never passed on to the element.
    expect(invalid).not.toMatch(/ invalid=/)
    // An `aria-invalid` the caller passes stays while `invalid` is off.
    expect(render(component, { 'aria-invalid': 'true' })).toContain('aria-invalid="true"')
  })

  test("an invalid field marks its input, and its root for the field's styles", async () => {
    const { component } = await generate(textFieldSet({ invalid: true }))
    const html = render(component, { invalid: true })
    expect(html).toMatch(/^<div[^>]*data-invalid="true"/)
    expect(html).toMatch(/<input[^>]*aria-invalid="true"/)
    expect(html.match(/aria-invalid/g)).toHaveLength(1)
    expect(render(component, { 'aria-invalid': 'true' })).toMatch(/<input[^>]*aria-invalid="true"/)
  })

  test("a slider starts at the design's value as Radix's list, within its range", async () => {
    const { component } = await generate(sliderComponent())
    // Radix places its range from the value, already on the server.
    expect(render(component)).toContain('right:40%')
    expect(render(component, { defaultValue: [25] })).toContain('right:75%')
  })

  test("a progress bar's indicator reaches the value's share of its range", async () => {
    const { component } = await generate(progressComponent())
    expect(render(component)).toContain('width:25%')
    expect(render(component, { value: 150 })).toContain('width:75%')
    // A value past the end fills the indicator, and no further.
    expect(render(component, { value: 500 })).toContain('width:100%')
  })

  test('the value places a progress indicator and a slider thumb, not where they are drawn', async () => {
    const progress = progressComponent()
    const indicator = [...progress.graph.getAllNodes()].find(({ name }) => name === 'Indicator')
    // Drawn full width and moved out of its track, as shadcn/ui draws one.
    if (indicator) progress.graph.updateNode(indicator.id, { x: -150, width: 200 })
    const rules = async (fixture: ReturnType<typeof sliderComponent>) => {
      const { files } = await generate(fixture)
      return [...cssRules(fileText(files, `${fixture.set.name}.module.css`)).values()]
    }
    expect((await rules(progress)).some((rule) => rule.left === '-150px')).toBe(false)
    // Radix places the thumb in a box of its own, which the thumb sits in as drawn.
    const slider = sliderComponent()
    const drawn = [...slider.graph.getAllNodes()].find(({ name }) => name === 'Thumb')
    if (drawn) slider.graph.updateNode(drawn.id, { y: -4 })
    const thumb = (await rules(slider)).find(
      (rule) => rule.width === '20px' && rule.height === '20px'
    )
    expect(thumb).toBeDefined()
    for (const property of ['position', 'left', 'top']) expect(thumb?.[property]).toBeUndefined()
  })

  test('a number field is a native number input between steppers named for what they do', async () => {
    const { component } = await generate(numberFieldComponent())
    const html = render(component)
    expect(html).toMatch(/<input[^>]*type="number"[^>]*value="2"/)
    expect(html).toMatch(/<input[^>]*min="1"[^>]*max="10"/)
    expect(html).toContain('aria-label="Decrease"')
    expect(html).toContain('aria-label="Increase"')
    expect(render(component, { defaultValue: 7 })).toMatch(/<input[^>]*value="7"/)
  })

  test('a text field takes its props on its input, starting empty with its placeholder', async () => {
    const { component } = await generate(textFieldSet())
    const html = render(component, { name: 'email', className: 'custom' })
    expect(html).toMatch(/<input[^>]*placeholder="Email"[^>]*name="email"/)
    // The caller's class goes on the root, as on every generated component.
    expect(html).toMatch(/^<div class="[^"]*custom/)
  })

  test('a textarea starts with its words', async () => {
    const { component } = await generate(textareaComponent())
    expect(render(component)).toMatch(/<textarea[^>]*>Tell us more<\/textarea>/)
  })
})

describe('generated React components', () => {
  test('a switch is a Radix switch whose state follows its props', async () => {
    const { files, component } = await generate(switchSet())
    expect(files.map((file) => file.path).sort()).toEqual([
      'Switch.module.css',
      'Switch.stories.ts',
      'Switch.tsx'
    ])
    const off = render(component)
    expect(off).toContain('role="switch"')
    expect(off).toContain('data-state="unchecked"')
    expect(render(component, { defaultChecked: true })).toContain('data-state="checked"')
    expect(render(component, { checked: true })).toContain('aria-checked="true"')
    expect(render(component, { disabled: true })).toContain('data-disabled=""')
    // Bun loads CSS modules as empty objects, so the generated classes are checked in the browser.
    expect(render(component, { className: 'custom' })).toContain('class="custom"')
  })

  test('a collapsible opens its content', async () => {
    const { component } = await generate(collapsibleSet())
    expect(render(component)).toContain('data-state="closed"')
    expect(render(component, { defaultOpen: true })).toMatch(/^<div data-state="open"/)
  })

  test('an overlay is the design element inside the Radix root, its trigger the button it holds', async () => {
    const { component, folder } = await generate(popoverSet())
    expect(await typeErrors(folder, 'Popover')).toEqual([])
    const trigger = (html: string) => /<button[^>]*>/.exec(html)?.[0] ?? ''
    // Radix's root renders no element, so the design's root takes the caller's props.
    const closed = render(component, { id: 'details' })
    expect(closed).toMatch(/^<div id="details"/)
    // The button is the trigger, which takes focus back when the content closes.
    expect(trigger(closed)).toContain('aria-expanded="false"')
    expect(closed).toMatch(/<div[^>]*><button/)
    expect(closed.match(/<button/g)).toHaveLength(1)
    const open = render(component, { defaultOpen: true })
    expect(trigger(open)).toContain('aria-expanded="true"')
    expect(trigger(open)).toContain('data-state="open"')
  })

  test('an overlay opens its content in a portal, placed by Radix where the design draws it', async () => {
    const { files } = await generate(popoverSet())
    const source = fileText(files, 'Popover.tsx')
    expect(source).toMatch(
      /<PopoverPrimitive.Portal>\s*<PopoverPrimitive.Content side="bottom" sideOffset=\{8\} align="start"/
    )
    // Outside the root in a portal, the content is styled from itself, and shown whenever open.
    const content = cssRules(fileText(files, 'Popover.module.css')).get('.popover__content')
    expect(content).toMatchObject({ width: '160px', position: 'relative' })
    expect(content).not.toHaveProperty('top')
    expect(content).not.toHaveProperty('display')
    const tooltip = await generate(tooltipSet())
    expect(await typeErrors(tooltip.folder, 'Tooltip')).toEqual([])
    expect(fileText(tooltip.files, 'Tooltip.tsx')).toMatch(
      /<TooltipPrimitive.Provider>\s*<TooltipPrimitive.Root [^>]*>[\s\S]*side="top"/
    )
    expect(render(tooltip.component)).toContain('data-state="closed"')
  })

  test('a trigger holding no button is one itself, and the content opens where a prop moves it', async () => {
    const sized = await generate(sizedPopoverSet())
    expect(await typeErrors(sized.folder, 'Popover')).toEqual([])
    expect(fileText(sized.files, 'Popover.tsx')).toMatch(
      /<PopoverPrimitive.Trigger asChild>\s*<button type="button" className=\{styles.popover__trigger\}>/
    )
    // A native button, so Enter and Space open the popover, drawn as the frame was.
    expect(
      cssRules(fileText(sized.files, 'Popover.module.css')).get('.popover .popover__trigger')
    ).toMatchObject({ border: 'none', padding: '0', background: 'none', display: 'block' })
    expect(
      cssRules(fileText(sized.files, 'Popover.module.css')).get(
        '.popover[data-size="Large"] .popover__trigger[data-state="open"]'
      )
    ).toMatchObject({ 'background-color': '#DB2626' })
    const placed = await generate(placedPopoverSet())
    expect(await typeErrors(placed.folder, 'Popover')).toEqual([])
    expect(fileText(placed.files, 'Popover.tsx')).toContain(
      'side={placement === "Below" ? "bottom" : "top"} sideOffset={8} align="start"'
    )
  })

  test('a boolean property that opens the overlay is its open model, not a gate on the content', async () => {
    const { files, folder } = await generate(booleanPopoverSet())
    expect(await typeErrors(folder, 'Popover')).toEqual([])
    const source = fileText(files, 'Popover.tsx')
    expect(source).toContain('<PopoverPrimitive.Root open={open}')
    // Radix mounts the content while open, so no prop of its own hides it then.
    expect(source).toMatch(/<PopoverPrimitive.Portal>\s*<PopoverPrimitive.Content className=/)
    expect(source).not.toContain('&&')
  })

  test('a dialog opens its content in a portal the app places', async () => {
    const { files, component, folder } = await generate(dialogSet())
    expect(await typeErrors(folder, 'Dialog')).toEqual([])
    expect(fileText(files, 'Dialog.tsx')).toMatch(
      /<DialogPrimitive.Portal>\s*<DialogPrimitive.Content className=/
    )
    expect(render(component, { defaultOpen: true })).toContain('aria-expanded="true"')
    const titled = await generate(titledDialogSet())
    expect(await typeErrors(titled.folder, 'Dialog')).toEqual([])
    const source = fileText(titled.files, 'Dialog.tsx')
    expect(source).toMatch(
      /<DialogPrimitive.Title asChild>\s*<div className=\{styles.dialog__title\}>/
    )
    expect(source).toMatch(/<DialogPrimitive.Description asChild>/)
  })

  test('a select shows its value in its trigger, the placeholder until one is chosen', async () => {
    const { files, component, folder } = await generate(selectSet())
    expect(await typeErrors(folder, 'Select')).toEqual([])
    const html = render(component)
    expect(html).toContain('role="combobox"')
    // Radix's label takes no class, so the text layer's span around it carries its look.
    expect(html).toMatch(/<span[^>]*><span style="pointer-events:none">Pick a fruit<\/span>/)
    expect(fileText(files, 'Select.tsx')).toMatch(
      /<SelectPrimitive.Content position="popper" side="bottom" sideOffset=\{4\}/
    )
    // Each item stands for the words it reads, which the trigger shows once it is chosen.
    expect(fileText(files, 'Select.tsx')).toMatch(
      /<SelectPrimitive.Item value="Banana" className=\{styles.select__banana\}>\s*<SelectPrimitive.ItemText asChild>\s*<span/
    )
    // Without a viewport, which Radix leaves optional, the content lists the items itself.
    const flat = await generate(selectSet({ viewport: false }))
    expect(await typeErrors(flat.folder, 'Select')).toEqual([])
    expect(fileText(flat.files, 'Select.tsx')).toMatch(
      /<SelectPrimitive.Content [^>]*>\s*<SelectPrimitive.Item value="Apple" className=\{styles.select__apple\}>/
    )
  })

  test('a text property is a prop the bound layer draws, kept off the root element', async () => {
    const { component, stories } = await generate(labelledButtonSet())
    expect(render(component)).toMatch(/>Save</)
    const sent = render(component, { label: 'Send <now>' })
    expect(sent).toMatch(/>Send &lt;now&gt;</)
    expect(sent).not.toContain('label=')
    const meta = stories.default as { args?: Record<string, unknown> }
    expect(meta.args).toMatchObject({ label: 'Save' })
  })

  test('an instance of another generated component uses it, even in open-only content, and an icon uses Iconify', async () => {
    const { files, component } = await generate(settingsSectionSet())
    const source = String(files.find((file) => file.path === 'Section.tsx')?.content)
    expect(source).toContain(`import { Switch } from "./Switch"`)
    expect(source).toContain('@iconify/react')
    const html = render(component, { defaultOpen: true })
    // The switch is the generated one, drawn on as the design places it, and only once.
    expect(html.match(/role="switch"/g)?.length).toBe(1)
    expect(html).toContain('data-state="checked"')
  })

  test('tabs show the panel of the chosen tab, by the slug of its label', async () => {
    const { component } = await generate(tabsComponent())
    const first = render(component)
    expect(first).toContain('role="tablist"')
    expect(first).toContain('Account settings')
    expect(first).not.toContain('Password settings')
    const second = render(component, { defaultValue: 'password' })
    expect(second).toContain('Password settings')
    expect(second).not.toContain('Account settings')
  })

  test('every tab trigger rests unchosen and takes the chosen look while active, in its place', async () => {
    const { files } = await generate(tabsComponent())
    const rules = cssRules(
      String(files.find((file) => file.path === 'Settings.module.css')?.content)
    )
    const [first, second] = ['.settings .settings__trigger', '.settings .settings__trigger-2'].map(
      (selector) => ({
        rest: rules.get(selector),
        active: rules.get(`${selector}[data-state="active"]`)
      })
    )
    // The design draws the first tab chosen; at rest it looks like the others, where it is drawn.
    expect(first?.rest?.['background-color']).toBe(second?.rest?.['background-color'])
    expect([first?.rest?.left, second?.rest?.left]).toEqual(['0px', '90px'])
    expect(first?.active).toEqual({ 'background-color': '#4F45E6' })
    expect(second?.active).toEqual(first?.active)
  })

  test('tabs drawn as Tab instances start on the selected one and keep a disabled tab disabled', async () => {
    const { component } = await generate(tabsOfTabSets())
    // Account, Password, and Billing, in their list's order.
    const [account, password, billing] = render(component).match(/<button[^>]*>/g) ?? []
    expect(account).toContain('aria-selected="true"')
    expect(password).not.toContain('disabled')
    expect(billing).toContain('disabled=""')
  })

  test('a layer drawn as a frame in one state and an instance in another is both', async () => {
    const { files, component } = await generate(badgeToggleSet())
    const css = cssRules(String(files.find((file) => file.path === 'Alert.module.css')?.content))
    // The pressed state uses the generated switch where the resting one draws its own badge.
    expect(render(component)).toContain('role="switch"')
    expect(css.get('.alert .alert__badge')?.display).toBe('none')
    expect(css.get('.alert[data-state="on"] .alert__badge')).toEqual({ display: 'revert' })
    expect(css.get('.alert[data-state="on"] .alert__badge-2')).toEqual({ display: 'none' })
  })

  test('a radio group writes an item component and chooses among its labelled items', async () => {
    const { files, component } = await generate(radioGroupComponent())
    expect(files.map((file) => file.path)).toContain('PlanItem.tsx')
    const checked = (html: string) =>
      [...html.matchAll(/<button[^>]*role="radio"[^>]*>/g)].map((tag) =>
        tag[0].includes('aria-checked="true"')
      )
    // The design draws the second item chosen.
    const drawn = render(component)
    expect(checked(drawn)).toEqual([false, true, false])
    expect(drawn).toContain('Team')
    expect(checked(render(component, { defaultValue: 'team' }))).toEqual([false, false, true])
  })

  test("a toggle group's items are the group's item, not the standalone toggle", async () => {
    const { files, component } = await generate(toggleGroupComponent())
    const group = String(files.find((file) => file.path === 'Plan.tsx')?.content)
    expect(group).toContain('PlanItem')
    expect(group).not.toMatch(/import \{? ?Toggle\b/)
    const html = render(component)
    expect([...html.matchAll(/data-state="(on|off)"/g)].map((match) => match[1])).toEqual([
      'on',
      'off'
    ])
  })

  test('an accordion opens the item it is given and starts with none', async () => {
    const { component } = await generate(accordionComponent())
    const states = (html: string) =>
      [...html.matchAll(/<button[^>]*aria-expanded="(true|false)"/g)].map((match) => match[1])
    expect(states(render(component))).toEqual(['false', 'false'])
    expect(states(render(component, { defaultValue: 'usage' }))).toEqual(['false', 'true'])
    // The heading around each trigger keeps its level but not its own margins.
    expect(render(component)).toMatch(/<h3[^>]*style="margin:0;font:inherit"/)
  })

  test('an accordion item’s header part is the heading its trigger is in', async () => {
    const { component } = await generate(accordionComponent({ header: 'part' }))
    const html = render(component)
    // One heading per item, the row the design draws, holding the trigger itself.
    expect(html.match(/<h3/g)).toHaveLength(2)
    expect(html).toMatch(/<h3[^>]*style="margin:0;font:inherit"[^>]*><button/)
    // Not a heading of its own inside the row, which would lay the trigger out apart from it.
    expect(html).not.toMatch(/<div><h3/)
  })

  test('a row around an accordion trigger that is no header part stays a row', async () => {
    const { component } = await generate(accordionComponent({ header: 'row' }))
    // The trigger has a heading of its own inside the row, which the design does not name.
    expect(render(component)).toMatch(/<div><h3[^>]*><button/)
  })

  test('a single choice group takes the single choice props Radix types', async () => {
    for (const fixture of [accordionComponent(), toggleGroupComponent()]) {
      const { folder } = await generate(fixture)
      expect(await typeErrors(folder, fixture.set.name)).toEqual([])
    }
  })

  test('a button sets its other variant properties as data attributes', async () => {
    const { component } = await generate(buttonSet())
    const large = render(component, { size: 'Large' })
    expect(large).toMatch(/^<button[^>]*type="button"/)
    expect(large).toContain('data-size="Large"')
  })
})

describe('generated React stories', () => {
  test('set the uncontrolled value so the play function can change it', async () => {
    const { component, stories } = await generate(switchSet())
    const meta = stories.default as { component: unknown; args: Props }
    expect(meta.component).toBe(component)
    expect(meta.args).toEqual({ defaultChecked: false, disabled: false })
    expect(stories.Checked?.args).toEqual({ defaultChecked: true })
    expect(typeof stories.Default?.play).toBe('function')
  })
})
