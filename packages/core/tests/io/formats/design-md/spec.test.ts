import { expect, setDefaultTimeout, test } from 'bun:test'

import { parseFrontmatter } from 'comark'

import { FigmaAPI } from '@open-pencil/core/figma-api'
import { readSpecMarkdown } from '@open-pencil/core/specs'
import { SceneGraph } from '@open-pencil/scene-graph'
import { isDesignSystemSpec } from '@open-pencil/scene-graph/specs'

import { OpenPencilAPI } from '#core/openpencil-api'

setDefaultTimeout(30_000)

test('a DESIGN.md spec placed with no Markdown is made from the document', async () => {
  const graph = new SceneGraph()
  const collection = graph.createCollection('Heritage')
  graph.createVariable('colors/primary', 'COLOR', collection.id, { r: 0, g: 0, b: 0, a: 1 })
  const radius = graph.createVariable('Card', 'FLOAT', collection.id, 12)
  radius.scopes = ['CORNER_RADIUS']
  const proxy = await new OpenPencilAPI(new FigmaAPI(graph)).createSpec('', { designSystem: true })
  const spec = graph.getNode(proxy.id)
  if (!spec) throw new Error('No spec')
  expect(spec.name).toBe('DESIGN')
  expect(isDesignSystemSpec(spec)).toBe(true)
  const markdown = await readSpecMarkdown(graph, spec)
  const { data, content } = parseFrontmatter(markdown)
  expect(data).toEqual({
    version: 'alpha',
    name: 'DESIGN',
    colors: { primary: '#000000' },
    rounded: { Card: '12px' }
  })
  expect(content.trim()).toBe(
    [
      '# DESIGN',
      '## Overview',
      '## Colors',
      '- **primary**: {colors.primary}',
      '## Typography',
      '## Layout',
      '## Shapes',
      '- **Card**: :token{name="Card"}',
      '## Motion',
      '## Components',
      "## Do's and Don'ts"
    ].join('\n\n')
  )
  // The generated tokens draw their values.
  expect(graph.getChildren(spec.id).some((layer) => layer.text.includes('●\u2009#000000'))).toBe(
    true
  )
})

test('a DESIGN.md spec placed on no page keeps the tokens the document lacks', async () => {
  const graph = new SceneGraph()
  const markdown = ['---', 'name: Heritage', 'rounded:', '  sm: 4px', '---', '', '# Heritage'].join(
    '\n'
  )
  const proxy = await new OpenPencilAPI(new FigmaAPI(graph)).createSpec(markdown, {
    designSystem: true,
    parent: graph.rootId
  })
  const spec = graph.getNode(proxy.id)
  if (!spec) throw new Error('No spec')
  const { data } = parseFrontmatter(await readSpecMarkdown(graph, spec))
  expect(data.rounded).toEqual({ sm: '4px' })
})
