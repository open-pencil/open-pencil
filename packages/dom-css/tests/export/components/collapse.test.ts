import { afterAll, describe, expect, test } from 'bun:test'

import { collapsibleSet, eased } from '#dom-css-tests/behaviours/fixtures/controls'
import { accordionComponent } from '#dom-css-tests/behaviours/fixtures/groups'
import {
  generate as generateVue,
  removeApp as removeVueApp,
  render as renderVue
} from '#dom-css-tests/export/components/sfc'
import {
  generate as generateReact,
  removeApp as removeReactApp,
  render as renderReact,
  typeErrors
} from '#dom-css-tests/export/components/tsx'
import { exportStorybook } from '#dom-css/index'

import { cssRules, fileText } from '@open-pencil/test-support/dom-css'

afterAll(removeVueApp)
afterAll(removeReactApp)

/** What the sliding layer needs only while its height animates, in both frames of each. */
const SLIDING = 'overflow: hidden; flex-shrink: 0; box-sizing: border-box;'
const CLOSED = 'height: 0; min-height: 0; padding-block: 0; border-block-width: 0;'

/** Every `@keyframes` of a sheet, by name: what its `from` and `to` declare. */
function keyframes(source: string): Map<string, Set<string>> {
  const found = new Map<string, Set<string>>()
  for (const [, name = '', body = ''] of source.matchAll(/@keyframes (\S+) \{ (.*\}) \}/g))
    found.set(name, (found.get(name) ?? new Set()).add(body))
  return found
}

const frames = (from: string, to: string) => new Set([`from { ${from} } to { ${to} }`])

describe('sliding content in Vue components', () => {
  test('a collapsible with a transition slides its content open and closed', async () => {
    const { files, component } = await generateVue(eased(collapsibleSet()))
    const source = fileText(files, 'Disclosure.vue')
    const rules = cssRules(source.slice(source.indexOf('<style')))
    const content = rules.get('.disclosure .disclosure__content')
    // The design does not clip, so neither does the content once it is open.
    expect(content?.overflow).toBeUndefined()
    expect(content?.display).toBeUndefined()
    for (const state of ['open', 'closed']) {
      const rule = rules.get(`.disclosure .disclosure__content[data-state="${state}"]`)
      const name = state === 'open' ? 'open' : 'close'
      expect(rule?.animation).toBe(`disclosure-content-${name} 200ms ease-out`)
    }
    // Important, so that no rule for a combination of variants shows it once it has closed.
    expect(source).toContain(
      '.disclosure .disclosure__content[hidden] { display: none !important; }'
    )
    const open = 'height: var(--reka-collapsible-content-height);'
    expect(keyframes(source)).toEqual(
      new Map([
        ['disclosure-content-open', frames(`${CLOSED} ${SLIDING}`, `${open} ${SLIDING}`)],
        ['disclosure-content-close', frames(`${open} ${SLIDING}`, `${CLOSED} ${SLIDING}`)]
      ])
    )
    // Closed content is still hidden once nothing animates.
    expect(await renderVue(component)).toMatch(/<div class="disclosure__content"[^>]* hidden/)
  })

  test('a collapsible’s content slides with Tailwind utilities and unscoped keyframes', async () => {
    const { files } = await generateVue(eased(collapsibleSet()), 'tailwind')
    const source = fileText(files, 'Disclosure.vue')
    const attribute = /<CollapsibleContent class="([^"]*)"/.exec(source)?.[1] ?? ''
    const classes = attribute.replaceAll('&amp;', '&').split(' ')
    expect(classes).not.toContain('overflow-hidden')
    expect(classes).not.toContain('hidden')
    expect(classes).toContain('data-[state=open]:animate-[disclosure-content-open_200ms_ease-out]')
    expect(classes).toContain(
      'data-[state=closed]:animate-[disclosure-content-close_200ms_ease-out]'
    )
    // Without Tailwind's preflight, nothing else keeps a two-variant display rule from showing it.
    expect(classes).toContain('[&[hidden]]:hidden!')
    // Scoping would rename the keyframes the utilities name.
    expect(source).toMatch(/<style>\s*@keyframes disclosure-content-open /)
  })

  test('sliding content in a stack takes the gap above it along', async () => {
    const fixture = eased(collapsibleSet())
    for (const variant of fixture.graph.getChildren(fixture.set.id))
      fixture.graph.updateNode(variant.id, { layoutMode: 'VERTICAL', itemSpacing: 8 })
    const { files } = await generateVue(fixture)
    const source = fileText(files, 'Disclosure.vue')
    // The gap closes with the height, rather than jumping away once the content is hidden.
    const closed = `${CLOSED} margin-top: calc(-1 * 8px); ${SLIDING}`
    const open = `height: var(--reka-collapsible-content-height); ${SLIDING}`
    expect(keyframes(source)).toEqual(
      new Map([
        ['disclosure-content-open-gap-8px', frames(closed, open)],
        ['disclosure-content-close-gap-8px', frames(open, closed)]
      ])
    )
  })

  test('two components of one name keep their own keyframes', async () => {
    // Tailwind styling shares keyframes between components, so names may only meet where they agree.
    const first = eased(collapsibleSet())
    const second = eased(collapsibleSet(first.graph))
    for (const variant of second.graph.getChildren(second.set.id))
      second.graph.updateNode(variant.id, { layoutMode: 'VERTICAL', itemSpacing: 8 })
    const files = await exportStorybook(second.graph, { framework: 'vue', styling: 'tailwind' })
    const sheets = files.filter((file) => file.path.endsWith('.vue'))
    expect(sheets).toHaveLength(2)
    const all = keyframes(sheets.map((file) => String(file.content)).join('\n'))
    expect([...all.keys()].sort()).toEqual([
      'disclosure-content-close',
      'disclosure-content-close-gap-8px',
      'disclosure-content-open',
      'disclosure-content-open-gap-8px'
    ])
    for (const bodies of all.values()) expect(bodies.size).toBe(1)
  })

  test('sliding content keeps its height in a stack too short for it', async () => {
    // Flexbox may shrink a layer with nothing in it, which Figma never does.
    const { files } = await generateVue(eased(collapsibleSet()))
    const source = fileText(files, 'Disclosure.vue')
    const content = cssRules(source.slice(source.indexOf('<style'))).get(
      '.disclosure .disclosure__content'
    )
    expect(content).toMatchObject({ 'flex-shrink': '0' })
  })

  test('a collapsible without a transition shows and hides its content at once', async () => {
    for (const styling of ['css', 'tailwind'] as const) {
      const { files } = await generateVue(collapsibleSet(), styling)
      const source = fileText(files, 'Disclosure.vue')
      expect(source).not.toMatch(/animat|keyframes|\[hidden\]/)
    }
  })

  test('an accordion item with a transition slides its content', async () => {
    const fixture = accordionComponent()
    const item = [...fixture.graph.getAllNodes()].find(
      (node) => node.type === 'COMPONENT_SET' && node.name === 'Disclosure'
    )
    if (!item) throw new Error('the accordion has no item set')
    eased({ graph: fixture.graph, set: item })
    const { files } = await generateVue(fixture)
    const source = fileText(files, 'PlanItem.vue')
    expect(source).toContain('@keyframes')
    expect(source).toMatch(/\[data-state="open"\] \{ animation: [\w-]+-open 200ms ease-out; \}/)
    expect(source).toContain('var(--reka-collapsible-content-height)')
  })
})

describe('sliding content in React components', () => {
  test('a collapsible with a transition slides its content open and closed', async () => {
    const { files, folder, component } = await generateReact(eased(collapsibleSet()))
    const sheet = fileText(files, 'Disclosure.module.css')
    const rules = cssRules(sheet)
    expect(rules.get('.disclosure .disclosure__content')?.display).toBeUndefined()
    expect(rules.get('.disclosure .disclosure__content[data-state="closed"]')?.animation).toBe(
      'disclosure-content-close 200ms ease-out'
    )
    expect(keyframes(sheet).get('disclosure-content-open')).toEqual(
      frames(`${CLOSED} ${SLIDING}`, `height: var(--radix-collapsible-content-height); ${SLIDING}`)
    )
    expect(await typeErrors(folder, 'Disclosure')).toEqual([])
    expect(renderReact(component)).toMatch(/<div[^>]* hidden=""/)
  })

  test('a collapsible’s content slides with Tailwind utilities and a keyframes sheet', async () => {
    const { files, folder } = await generateReact(eased(collapsibleSet()), 'tailwind')
    const source = fileText(files, 'Disclosure.tsx')
    expect(source).toContain('import "./Disclosure.css"')
    expect(source).toContain('data-[state=open]:animate-[disclosure-content-open_200ms_ease-out]')
    expect(fileText(files, 'Disclosure.css')).toContain('@keyframes disclosure-content-close ')
    expect(await typeErrors(folder, 'Disclosure')).toEqual([])
  })

  test('a collapsible without a transition shows and hides its content at once', async () => {
    for (const styling of ['css', 'tailwind'] as const) {
      const { files } = await generateReact(collapsibleSet(), styling)
      expect(files.map((file) => file.path)).not.toContain('Disclosure.css')
      for (const file of files)
        expect(String(file.content)).not.toMatch(/animat|keyframes|\[hidden\]/)
    }
  })
})
