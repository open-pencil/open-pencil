import { afterAll, describe, expect, test } from 'bun:test'

import { buttonSet, toggleSet } from '#dom-css-tests/behaviours/fixtures/controls'
import {
  accordionComponent,
  radioGroupComponent,
  tabsComponent
} from '#dom-css-tests/behaviours/fixtures/groups'
import { plainBadgeSet } from '#dom-css-tests/behaviours/fixtures/plain'
import { withBlendedShadow } from '#dom-css-tests/behaviours/fixtures/sets'
import { generate, removeApp, render, typeErrors } from '#dom-css-tests/export/components/tsx'
import { createElement } from 'react'

import { SceneGraph } from '@open-pencil/scene-graph'
import { fileText } from '@open-pencil/test-support/dom-css'

afterAll(removeApp)

describe('generated React components with a blended shadow on a part', () => {
  test('tabs still pair triggers and panels by their labels', async () => {
    for (const part of ['List', 'Panels']) {
      const { component } = await generate(withBlendedShadow(tabsComponent(), part))
      expect(render(component)).toContain('Account settings')
      const second = render(component, { defaultValue: 'password' })
      expect(second).toContain('Password settings')
      expect(second).not.toContain('Account settings')
      expect(second).toContain('data-open-pencil-shadow')
    }
  })

  test('a radio group and an accordion still choose among their own items', async () => {
    const radios = await generate(withBlendedShadow(radioGroupComponent(), 'Items'))
    const checked = [...render(radios.component).matchAll(/role="radio"[^>]*>/g)].map((tag) =>
      tag[0].includes('aria-checked="true"')
    )
    expect(checked).toEqual([false, true, false])
    const accordion = await generate(withBlendedShadow(accordionComponent(), 'Items'))
    const expanded = render(accordion.component, { defaultValue: 'usage' }).match(
      /aria-expanded="(true|false)"/g
    )
    expect(expanded).toEqual(['aria-expanded="false"', 'aria-expanded="true"'])
  })

  test('a root that draws no layers still shows the children the caller passes', async () => {
    const fixture = buttonSet()
    for (const variant of fixture.graph.getChildren(fixture.set.id)) {
      withBlendedShadow(fixture, variant.name)
    }
    const { component, folder } = await generate(fixture)
    expect(await typeErrors(folder, 'Button')).toEqual([])
    expect(render(component, { children: 'Save' })).toMatch(
      /<button[^>]*>\s*<div aria-hidden="true"[^>]*><\/div>Save<\/button>/
    )
  })

  test('a Radix root keeps its shadow on the element the caller slots it onto', async () => {
    for (const name of ['Toggle', 'SlotPrimitive']) {
      const fixture = toggleSet()
      fixture.graph.updateNode(fixture.set.id, { name })
      const labels = [...fixture.graph.getAllNodes()].filter((node) => node.name === 'Label')
      for (const label of labels) {
        fixture.graph.deleteNode(label.id)
      }
      for (const variant of fixture.graph.getChildren(fixture.set.id)) {
        withBlendedShadow(fixture, variant.name)
      }
      const { component, folder } = await generate(fixture)
      expect(await typeErrors(folder, name)).toEqual([])
      const link = createElement('a', { href: '/' }, 'Save')
      expect(render(component, { asChild: true, children: link })).toMatch(
        /^<a href="\/"[^>]*><div aria-hidden="true" data-open-pencil-shadow="drop"><\/div>Save<\/a>$/
      )
    }
  })

  test('the Slot alias steps past a component the root draws an instance of', async () => {
    const graph = new SceneGraph()
    const inner = toggleSet(graph)
    graph.updateNode(inner.set.id, { name: 'SlotPrimitive' })
    const shown = graph.getChildren(inner.set.id)[0]
    if (!shown) {
      throw new Error('Expected a SlotPrimitive variant')
    }
    const fixture = toggleSet(graph)
    for (const variant of graph.getChildren(fixture.set.id)) {
      withBlendedShadow(fixture, variant.name)
      graph.createInstance(shown.id, variant.id, { name: 'Inner' })
    }
    const { files, folder } = await generate(fixture)
    expect(await typeErrors(folder, 'Toggle')).toEqual([])
    const source = fileText(files, 'Toggle.tsx')
    expect(source).toContain('import { SlotPrimitive } from "./SlotPrimitive"')
    expect(source).toContain('import { Slot as SlotPrimitive2 } from "radix-ui"')
  })

  test('a slot keeps its shadow when the caller fills it', async () => {
    const { component } = await generate(withBlendedShadow(plainBadgeSet(), 'Extra'))
    const filled = render(component, { extra: createElement('b', null, 'Custom') })
    expect(filled).toMatch(/data-open-pencil-shadow[\s\S]*<b>Custom<\/b>/)
    expect(filled).not.toContain('Note')
  })
})
