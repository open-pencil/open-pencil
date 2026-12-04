import { afterAll, describe, expect, test } from 'bun:test'

import {
  compiled,
  removeApp as removeVueApp,
  render,
  withoutComments
} from '#dom-css-tests/export/components/sfc'
import { iconToolbar } from '#dom-css-tests/export/components/swap-fixtures'
import {
  removeApp as removeReactApp,
  typeErrors,
  written
} from '#dom-css-tests/export/components/tsx'
import { layerComponents } from '#dom-css/export'
import type { Component } from 'vue'

afterAll(async () => {
  await Promise.all([removeReactApp(), removeVueApp()])
})

describe('generated React instance swaps', () => {
  test('a component and the instance that swaps its icon type-check', async () => {
    const { graph, toolbar } = iconToolbar()
    const components = await layerComponents(graph, [toolbar.id], 'react')
    const folder = await written(
      'Toolbar',
      components.flatMap((component) => component.files)
    )
    expect(await typeErrors(folder, 'Toolbar')).toEqual([])
  })
})

describe('generated Vue instance swaps', () => {
  test('an instance that swaps the icon renders it in the component’s slot', async () => {
    const { graph, toolbar } = iconToolbar()
    const components = await layerComponents(graph, [toolbar.id], 'vue')
    const folder = await compiled(
      'Toolbar',
      components.flatMap((component) => component.files)
    )
    const module: { default: Component } = await import(`${folder}/Toolbar.vue.ts`)

    const html = withoutComments(await render(module.default))

    // Each button's root carries the class the toolbar places it by.
    const buttons = html.split(/toolbar__icon-button(?:-2)?"/).slice(1)
    expect(buttons).toHaveLength(2)
    expect(buttons[0]).toContain('toolbar__shape')
    expect(buttons[0]).not.toContain('icon-button__shape')
    expect(buttons[1]).toContain('icon-button__shape')
  })
})
