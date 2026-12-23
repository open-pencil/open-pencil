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

import { cssRules, fileText } from '@open-pencil/test-support/dom-css'

afterAll(removeVueApp)
afterAll(removeReactApp)

describe('sliding content in Vue components', () => {
  test('a collapsible with a transition slides its content open and closed', async () => {
    const { files, component } = await generateVue(eased(collapsibleSet()))
    const source = fileText(files, 'Disclosure.vue')
    const rules = cssRules(source.slice(source.indexOf('<style')))
    const content = rules.get('.disclosure .disclosure__content')
    expect(content?.overflow).toBe('hidden')
    expect(content?.display).toBeUndefined()
    for (const state of ['open', 'closed']) {
      const rule = rules.get(`.disclosure .disclosure__content[data-state="${state}"]`)
      const name = state === 'open' ? 'open' : 'close'
      expect(rule?.animation).toBe(`disclosure-content-${name} 200ms ease-out`)
    }
    expect(rules.get('.disclosure .disclosure__content[hidden]')?.display).toBe('none')
    expect(source).toContain(
      '@keyframes disclosure-content-open { from { height: 0; min-height: 0; padding-block: 0; border-block-width: 0; } to { height: var(--reka-collapsible-content-height); } }'
    )
    expect(source).toContain(
      '@keyframes disclosure-content-close { from { height: var(--reka-collapsible-content-height); } to { height: 0; min-height: 0; padding-block: 0; border-block-width: 0; } }'
    )
    // Closed content is still hidden once nothing animates.
    expect(await renderVue(component)).toMatch(/<div class="disclosure__content"[^>]* hidden/)
  })

  test('a collapsible’s content slides with Tailwind utilities and unscoped keyframes', async () => {
    const { files } = await generateVue(eased(collapsibleSet()), 'tailwind')
    const source = fileText(files, 'Disclosure.vue')
    const attribute = /<CollapsibleContent class="([^"]*)"/.exec(source)?.[1] ?? ''
    const classes = attribute.replaceAll('&amp;', '&').split(' ')
    expect(classes).toContain('overflow-hidden')
    expect(classes).not.toContain('hidden')
    expect(classes).toContain('data-[state=open]:animate-[disclosure-content-open_200ms_ease-out]')
    expect(classes).toContain(
      'data-[state=closed]:animate-[disclosure-content-close_200ms_ease-out]'
    )
    expect(classes).toContain('[&[hidden]]:hidden')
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
    expect(source).toContain(
      'to { height: 0; min-height: 0; padding-block: 0; border-block-width: 0; margin-top: calc(-1 * 8px); }'
    )
    expect(source).toContain(
      'from { height: 0; min-height: 0; padding-block: 0; border-block-width: 0; margin-top: calc(-1 * 8px); }'
    )
  })

  test('sliding content keeps its height in a stack too short for it', async () => {
    // Clipping lets flexbox shrink a layer to nothing, which Figma never does.
    const { files } = await generateVue(eased(collapsibleSet()))
    const source = fileText(files, 'Disclosure.vue')
    const content = cssRules(source.slice(source.indexOf('<style'))).get(
      '.disclosure .disclosure__content'
    )
    expect(content).toMatchObject({ overflow: 'hidden', 'flex-shrink': '0' })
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
    expect(sheet).toContain(
      '@keyframes disclosure-content-open { from { height: 0; min-height: 0; padding-block: 0; border-block-width: 0; } to { height: var(--radix-collapsible-content-height); } }'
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
