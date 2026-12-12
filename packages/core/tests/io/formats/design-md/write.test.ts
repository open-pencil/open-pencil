import { describe, expect, setDefaultTimeout, test } from 'bun:test'

import { parseFrontmatter } from 'comark'

import { SceneGraph } from '@open-pencil/scene-graph'

import { BUILTIN_IO_FORMATS, IORegistry } from '#core/io'
import { readTokenSources, writeDesignMarkdown } from '#core/io/formats/design-md'
import { designFrontmatter } from '#core/io/formats/design-md/write'
import {
  defaultTokenImportOptions,
  importTokensIntoGraph,
  planTokenImport
} from '#core/io/formats/design-tokens'
import { readSpecMarkdown } from '#core/specs'

import { HERITAGE } from './fixture'

setDefaultTimeout(30_000)

async function importInto(graph: SceneGraph, markdown: string) {
  const bundle = await readTokenSources([{ path: 'DESIGN.md', text: markdown }])
  const plan = planTokenImport(graph, bundle, defaultTokenImportOptions(graph, bundle))
  importTokensIntoGraph(graph, graph.getPages()[0].id, plan)
}

function frontMatter(markdown: string): Record<string, unknown> {
  return parseFrontmatter(markdown).data
}

describe('writing a DESIGN.md', () => {
  test('a DESIGN.md read in writes its tokens back where they were', async () => {
    const graph = new SceneGraph()
    await importInto(graph, HERITAGE)
    const { markdown, issues } = await writeDesignMarkdown(graph, { markdown: HERITAGE })
    expect(issues).toEqual([])
    expect(frontMatter(markdown)).toEqual({
      version: 'alpha',
      name: 'Heritage',
      description: 'Architectural minimalism',
      colors: {
        primary: '#1A1C1E',
        tertiary: '#B8422E',
        'on-tertiary': '{colors.primary}',
        light: { surface: '#F7F5F2' }
      },
      typography: {
        h1: {
          fontFamily: 'Public Sans',
          fontSize: '48px',
          fontWeight: 700,
          lineHeight: 1.1,
          letterSpacing: '-0.02em'
        },
        'body-md': {
          fontFamily: 'Inter',
          fontSize: '16px',
          fontWeight: 400,
          lineHeight: 1.2,
          letterSpacing: '0px',
          // No text style holds it, so it is kept as the file wrote it.
          fontFeature: '"tnum"'
        }
      },
      rounded: { sm: '4px', md: '8px' },
      spacing: { sm: '8px', lg: '1.5rem', columns: 12 },
      motion: { fast: { duration: '150ms', timingFunction: 'cubic-bezier(0, 0, 0.58, 1)' } },
      components: { 'button-primary': { backgroundColor: '{colors.tertiary}' } }
    })
  })

  test('the body is kept as written, without the yaml blocks whose tokens moved up', async () => {
    const graph = new SceneGraph()
    await importInto(graph, HERITAGE)
    const { markdown } = await writeDesignMarkdown(graph, { markdown: HERITAGE })
    expect(parseFrontmatter(markdown).content.trim()).toBe(
      [
        '## Overview',
        'Architectural minimalism meets journalistic gravitas.',
        '## Shapes',
        'Soft corners.'
      ].join('\n\n')
    )
  })

  test('what it writes reads back into the same variables', async () => {
    const first = new SceneGraph()
    await importInto(first, HERITAGE)
    const { markdown } = await writeDesignMarkdown(first, { markdown: HERITAGE })
    const second = new SceneGraph()
    await importInto(second, markdown)
    const values = (graph: SceneGraph) =>
      graph
        .getLiveVariables()
        .map((variable) => [variable.name, variable.type, Object.values(variable.valuesByMode)[0]])
        .sort()
    // Aliases point at variables of their own graph; their targets' names must match.
    const named = (graph: SceneGraph) =>
      values(graph).map(([name, type, value]) =>
        typeof value === 'object' && value && 'aliasId' in value
          ? [name, type, graph.variables.get(value.aliasId)?.name]
          : [name, type, value]
      )
    expect(named(second)).toEqual(named(first))
  })

  test('variables named outside the sections go in by type and scope', async () => {
    const graph = new SceneGraph()
    const brand = graph.createCollection('Brand')
    graph.renameMode(brand.id, brand.defaultModeId, 'Light')
    graph.addMode(brand.id, 'dark', 'Dark')
    const accent = graph.createVariable('Accent', 'COLOR', brand.id, { r: 1, g: 0, b: 0, a: 0.5 })
    accent.valuesByMode.dark = { r: 0, g: 0, b: 1, a: 1 }
    const card = graph.createVariable('Radius/Card', 'FLOAT', brand.id, 12)
    card.scopes = ['CORNER_RADIUS']
    graph.createVariable('Gap', 'FLOAT', brand.id, 16)
    graph.createVariable('Label', 'STRING', brand.id, 'Hello')
    const { markdown, issues } = await writeDesignMarkdown(graph)
    expect(frontMatter(markdown)).toEqual({
      version: 'alpha',
      colors: { Accent: '#FF000080' },
      rounded: { Radius: { Card: '12px' } },
      spacing: { Gap: '16px' }
    })
    expect(issues.map((issue) => issue.name)).toEqual(['Label', 'Brand'])
  })

  test('a document of no tokens is front matter and a title', async () => {
    const { markdown } = await writeDesignMarkdown(new SceneGraph(), { name: 'Empty' })
    expect(markdown).toBe('---\nversion: alpha\nname: Empty\n---\n\n# Empty\n')
  })

  test('a Display P3 document keeps its colors in Display P3', async () => {
    const graph = new SceneGraph()
    graph.documentColorSpace = 'display-p3'
    const collection = graph.createCollection('Colors')
    graph.createVariable('Red', 'COLOR', collection.id, { r: 1, g: 0, b: 0, a: 1 })
    const { markdown } = await writeDesignMarkdown(graph)
    expect(frontMatter(markdown).colors).toEqual({ Red: 'color(display-p3 1 0 0)' })
  })
})

describe('what a DESIGN.md has no place for', () => {
  test('spacing holds plain counts, not booleans or percents', async () => {
    const graph = new SceneGraph()
    const collection = graph.createCollection('Layout')
    graph.createVariable('spacing/columns', 'FLOAT', collection.id, 12).unit = 'none'
    graph.createVariable('spacing/enabled', 'BOOLEAN', collection.id, true)
    graph.createVariable('spacing/share', 'FLOAT', collection.id, 50).unit = '%'
    const { markdown, issues } = await writeDesignMarkdown(graph)
    expect(frontMatter(markdown).spacing).toEqual({ columns: 12 })
    expect(issues.map((issue) => issue.name).sort()).toEqual(['spacing/enabled', 'spacing/share'])
  })

  test('a token that is also a group is reported, not written over', async () => {
    const graph = new SceneGraph()
    const collection = graph.createCollection('Colors')
    graph.createVariable('brand', 'COLOR', collection.id, { r: 1, g: 0, b: 0, a: 1 })
    graph.createVariable('brand/light', 'COLOR', collection.id, { r: 1, g: 0.5, b: 0.5, a: 1 })
    const { markdown, issues } = await writeDesignMarkdown(graph)
    expect(frontMatter(markdown).colors).toEqual({ brand: { light: '#FF8080' } })
    expect(issues.map((issue) => issue.name)).toEqual(['brand'])
  })

  test('a reference names the token of its own collection', async () => {
    const graph = new SceneGraph()
    const colors = graph.createCollection('Colors')
    const primary = graph.createVariable('Primary', 'COLOR', colors.id, { r: 0, g: 0, b: 0, a: 1 })
    graph.createVariable('Ink', 'COLOR', colors.id, { aliasId: primary.id })
    const sizes = graph.createCollection('Sizes')
    graph.createVariable('Primary', 'FLOAT', sizes.id, 8)
    const { markdown, issues } = await writeDesignMarkdown(graph)
    expect(frontMatter(markdown)).toMatchObject({
      colors: { Primary: '#000000', Ink: '{colors.Primary}' },
      spacing: { Primary: '8px' }
    })
    expect(issues).toEqual([])
  })

  test('the other keys of a yaml block whose tokens move up go into the front matter', async () => {
    const markdown = '# Brand\n\n```yaml\ncolors:\n  a: "#000000"\ncomponents:\n  card: {}\n```\n'
    const written = await writeDesignMarkdown(new SceneGraph(), { markdown })
    expect(frontMatter(written.markdown).components).toEqual({ card: {} })
    expect(written.markdown).not.toContain('```yaml')
  })

  test('a yaml block’s keys join a front matter group of the same name', async () => {
    const markdown =
      '---\ncomponents:\n  card: {}\n---\n\n```yaml\ncolors:\n  a: "#000000"\ncomponents:\n  chip: {}\n```\n'
    const written = await writeDesignMarkdown(new SceneGraph(), { markdown })
    expect(frontMatter(written.markdown).components).toEqual({ card: {}, chip: {} })
  })
})

describe('rewriting a DESIGN.md front matter', () => {
  test('a field no text style holds is kept under a group named after a field', () => {
    const body = { fontFamily: 'Inter', fontSize: '16px' }
    const front = designFrontmatter(
      { typography: { fontSize: { body } } },
      { typography: { fontSize: { body: { ...body, fontFeature: '"tnum"' } } } }
    )
    expect(front.typography).toEqual({ fontSize: { body: { ...body, fontFeature: '"tnum"' } } })
  })
})

describe('the DESIGN.md format', () => {
  const io = new IORegistry(BUILTIN_IO_FORMATS)

  test('a file named DESIGN.md opens as a spec with its tokens imported', async () => {
    const { graph, sourceFormat } = await io.readDocument({
      name: 'docs/DESIGN.md',
      data: new TextEncoder().encode(HERITAGE)
    })
    expect(sourceFormat).toBe('design-md')
    expect(graph.getLiveCollections().map((collection) => collection.name)).toEqual(['Heritage'])
    const [spec] = graph.getChildren(graph.getPages()[0].id)
    expect(spec.type).toBe('SPEC')
    expect(graph.getLiveVariables()).toHaveLength(11)
    // The spec keeps every token in its front matter: the yaml block's moved up into it.
    const markdown = await readSpecMarkdown(graph, spec)
    // Drawn once its tokens are imported, the front matter is written as the document holds them.
    expect(frontMatter(markdown).rounded).toEqual({ sm: '4px', md: '8px' })
    expect(parseFrontmatter(markdown).content).not.toContain('```yaml')
  })

  test('other Markdown opens as Markdown, with no tokens read', async () => {
    const { graph, sourceFormat } = await io.readDocument({
      name: 'README.md',
      data: new TextEncoder().encode(HERITAGE)
    })
    expect(sourceFormat).toBe('md')
    expect(graph.getLiveCollections()).toEqual([])
  })

  test('a spec exports with the document’s tokens in its front matter', async () => {
    const { graph } = await io.readDocument({
      name: 'DESIGN.md',
      data: new TextEncoder().encode(HERITAGE)
    })
    const primary = graph.getLiveVariables().find((variable) => variable.name === 'colors/primary')
    if (!primary) throw new Error('No primary color')
    primary.valuesByMode[Object.keys(primary.valuesByMode)[0]] = { r: 0, g: 0, b: 0, a: 1 }
    const [spec] = graph.getChildren(graph.getPages()[0].id)
    const result = await io.exportContent('design-md', {
      graph,
      target: { scope: 'node', nodeId: spec.id }
    })
    expect(result.extension).toBe('md')
    expect(typeof result.data === 'string' && frontMatter(result.data).colors).toMatchObject({
      primary: '#000000'
    })
  })
})
