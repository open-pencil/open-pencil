import { beforeAll, describe, expect, test } from 'bun:test'

import { APP_UI_KIT } from '#kits/app-ui/kit'
import { buildKitGraph } from '#kits/build'

import { getPageColor } from '@open-pencil/core/figma-api'
import { duplicateLibraryAssetKeys, publishableLibraryRoots } from '@open-pencil/core/library'
import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { missingBindings, readBehaviour } from '@open-pencil/scene-graph/behaviours'

let graph: SceneGraph

/** The app's components compile through Vite on the first build. */
const BUILD_TIMEOUT = 300_000

beforeAll(async () => {
  graph = await buildKitGraph(APP_UI_KIT)
}, BUILD_TIMEOUT)

function set(name: string): SceneNode {
  const found = [...graph.getAllNodes()].find(
    (node) => node.type === 'COMPONENT_SET' && node.name === name
  )
  if (!found) throw new Error(`No set ${name}`)
  return found
}

describe('the OpenPencil UI kit', () => {
  test('draws each component on a page of its own, on the app’s canvas color', () => {
    const pages = graph.getPages()
    expect(pages.map((page) => page.name)).toEqual([
      'Button',
      'Input',
      'Alert',
      'Checkbox',
      'Switch',
      'Tabs',
      'Collapsible',
      'Select',
      'Dialog'
    ])
    const colors = new Set(pages.map((page) => JSON.stringify(getPageColor(page))))
    expect(colors.size).toBe(1)
  })

  test.each([
    ['Button', 360, ['Color', 'Variant', 'Size', 'State']],
    ['Input', 40, ['Size', 'Filled', 'State', 'Value']],
    ['Checkbox', 10, ['Checked', 'State', 'Indicator']],
    ['Switch', 10, ['Checked', 'State', 'Thumb']],
    ['Select', 20, ['Size', 'State']],
    ['Alert', 4, ['Tone']]
  ] as const)('draws %s as a set of %i variants with its properties', (name, count, properties) => {
    const owner = set(name)
    expect(graph.getChildren(owner.id)).toHaveLength(count)
    expect(owner.componentPropertyDefinitions.map((definition) => definition.name)).toEqual([
      ...properties
    ])
  })

  test.each([
    ['Button', 'button'],
    ['Input', 'textField'],
    ['Checkbox', 'checkbox'],
    ['Switch', 'switch'],
    ['Tab', 'tab'],
    ['Tabs', 'tabs'],
    ['Collapsible', 'collapsible']
  ] as const)('makes %s behave as a %s, with nothing left to bind', (name, kind) => {
    const owner = set(name)
    const behaviour = readBehaviour(owner)
    expect(behaviour?.kind).toBe(kind)
    if (!behaviour) return
    expect(missingBindings(graph, owner, behaviour)).toEqual([])
  })

  test('draws each set again in Light as instances of its variants at rest', () => {
    const instances = [...graph.getAllNodes()].filter((node) => node.type === 'INSTANCE')
    const of = (name: string) =>
      instances.filter((node) => {
        const component = graph.getNode(node.componentId ?? '')
        return component && graph.getNode(component.parentId ?? '')?.name === name
      })
    expect(of('Button')).toHaveLength(72)
    expect(of('Checkbox').map((node) => graph.getNode(node.componentId ?? '')?.name)).toEqual([
      'Checked=Off, State=Default',
      'Checked=On, State=Default'
    ])
  })

  test('keeps a focus ring around a bordered field and button', () => {
    const variant = (setName: string, name: string) => {
      const found = graph.getChildren(set(setName).id).find((child) => child.name === name)
      if (!found) throw new Error(`No ${name}`)
      return found
    }
    // A bordered button with a background spreads its ring by clipping, as Figma spreads one.
    const subtle = variant('Button', 'Color=Primary, Variant=Subtle, Size=Sm, State=Focus')
    expect(subtle.clipsContent).toBe(true)
    expect(
      subtle.effects.map(({ spread, showShadowBehindNode }) => [spread, showShadowBehindNode])
    ).toEqual([[1, false]])
    // A bordered button without one draws the ring in its border's place.
    const outline = variant('Button', 'Color=Neutral, Variant=Outline, Size=Sm, State=Focus')
    expect(outline.strokes.map((stroke) => stroke.align)).toEqual(['OUTSIDE'])
  })

  test('publishes every set as a library asset with a key of its own', () => {
    expect(publishableLibraryRoots(graph).length).toBeGreaterThanOrEqual(10)
    expect([...duplicateLibraryAssetKeys(graph)]).toEqual([])
  })
})
