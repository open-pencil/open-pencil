import { describe, expect, test } from 'bun:test'

import { FigmaAPI } from '@open-pencil/core/figma-api'
import { SceneGraph } from '@open-pencil/scene-graph'
import { readCodeLink } from '@open-pencil/scene-graph/code-components'

import { setCodeLink } from '#core/tools/code-links'
import { designToComponentMap } from '#core/tools/codegen'
import { getComponents, getNode } from '#core/tools/read'

const BUTTON = { path: 'src/ui/Button.tsx', export: 'Button' }

describe('code link tools', () => {
  test('agents link a main component to its code and read the link back', async () => {
    const figma = new FigmaAPI(new SceneGraph())
    const button = figma.createComponent()
    button.name = 'Button'

    expect(await setCodeLink.execute(figma, { id: button.id, link: BUTTON })).toEqual({
      id: button.id,
      codeLink: BUTTON
    })
    expect(await getNode.execute(figma, { id: button.id })).toMatchObject({ codeLink: BUTTON })
    expect(await getComponents.execute(figma, { source: 'document' })).toMatchObject({
      components: [{ id: button.id, codeLink: BUTTON }]
    })
    expect(await designToComponentMap.execute(figma, {})).toMatchObject({
      components: [{ id: button.id, codeLink: BUTTON }]
    })
  })

  test('a variant links its set, and null takes the link off', async () => {
    const graph = new SceneGraph()
    const figma = new FigmaAPI(graph)
    const primary = figma.createComponent()
    const secondary = figma.createComponent()
    const set = figma.combineAsVariants([primary, secondary], figma.currentPage)

    await setCodeLink.execute(figma, {
      id: primary.id,
      link: { path: 'src/ui/Button.tsx', repository: 'https://github.com/acme/app' }
    })
    const kept = graph.getNode(set.id)
    expect(kept && readCodeLink(kept)).toEqual({
      path: 'src/ui/Button.tsx',
      repository: 'https://github.com/acme/app'
    })
    const variant = graph.getNode(primary.id)
    expect(variant && readCodeLink(variant)).toBeNull()

    expect(await setCodeLink.execute(figma, { id: secondary.id, link: null })).toEqual({
      id: secondary.id,
      codeLink: null
    })
    expect(await getNode.execute(figma, { id: set.id, depth: 0 })).not.toHaveProperty('codeLink')
  })

  test('a layer that is not a main component takes no link', async () => {
    const figma = new FigmaAPI(new SceneGraph())
    const frame = figma.createFrame()
    frame.name = 'Card'
    expect(await setCodeLink.execute(figma, { id: frame.id, link: BUTTON })).toEqual({
      error: 'Card is not a main component or component set'
    })
  })

  test('a link written into the file by hand with no path reads as none', () => {
    const graph = new SceneGraph()
    const figma = new FigmaAPI(graph)
    const button = figma.createComponent()
    graph.updateNode(button.id, {
      pluginData: [{ pluginId: 'open-pencil', key: 'codeLink', value: '{"export":"Button"}' }]
    })
    const node = graph.getNode(button.id)
    expect(node && readCodeLink(node)).toBeNull()
  })
})
