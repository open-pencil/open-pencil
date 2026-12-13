import { describe, expect, test } from 'bun:test'

import { FigmaAPI } from '@open-pencil/core/figma-api'
import { SceneGraph } from '@open-pencil/scene-graph'

import {
  designToTokens,
  importDesignTokens,
  type DesignTokensResult
} from '#core/tools/codegen/tokens'

type Args = Parameters<typeof designToTokens.execute>[1]

/** `defineTool` erases a tool's result to `unknown`; the tool exports `DesignTokensResult`. */
const exportTokens = async (figma: FigmaAPI, args: Args): Promise<DesignTokensResult> =>
  (await designToTokens.execute(figma, args)) as DesignTokensResult

async function run(figma: FigmaAPI, args: Args) {
  const result = await exportTokens(figma, args)
  if ('files' in result) throw new Error('Expected a stylesheet')
  return result
}

function themeTokens() {
  const graph = new SceneGraph()
  const figma = new FigmaAPI(graph)
  const primitives = graph.createCollection('Primitives')
  const blue = graph.createVariable('Blue/500', 'COLOR', primitives.id, {
    r: 0.23,
    g: 0.51,
    b: 0.96,
    a: 1
  })
  const theme = graph.createCollection('Theme')
  graph.renameMode(theme.id, theme.defaultModeId, 'Light')
  graph.addMode(theme.id, 'dark', 'Dark')
  const primary = graph.createVariable('Primary', 'COLOR', theme.id, { aliasId: blue.id })
  primary.valuesByMode.dark = { r: 0.58, g: 0.77, b: 0.99, a: 1 }
  graph.createVariable('Gap', 'FLOAT', theme.id, 8)
  return figma
}

describe('export_design_tokens', () => {
  test('writes defaults, mode scopes, and aliases as references', async () => {
    const result = await run(themeTokens(), { format: 'css' })
    expect(result.output).toContain('--color-primary: var(--color-blue-500);')
    expect(result.output).toContain('[data-theme="dark"] {\n  --color-primary: #94C4FC;\n}')
    expect(result.tokenCount).toBe(3)
    expect(result.issues).toEqual([])
  })

  test('keeps references to tokens left out by a filter', async () => {
    const result = await run(themeTokens(), { format: 'css', collection: 'theme', type: 'COLOR' })
    expect(result.output).toContain('--color-primary: var(--color-blue-500);')
    expect(result.output).not.toContain('--color-blue-500:')
    expect(result.output).not.toContain('--gap')
    expect(result.tokenCount).toBe(1)
  })

  test('writes a Tailwind v4 theme with a variant per mode', async () => {
    const result = await run(themeTokens(), { format: 'tailwind' })
    expect(result.output).toStartWith('@theme {')
    expect(result.output).toContain(':root {\n  --gap: 8px;\n}')
    expect(result.output).toContain(
      '@custom-variant dark (&:where([data-theme="dark"], [data-theme="dark"] *));'
    )
  })

  test('writes W3C design token files for the dtcg format', async () => {
    const result = await exportTokens(themeTokens(), { format: 'dtcg' })
    if (!('files' in result)) throw new Error('Expected token files')
    expect(result.files.map((file) => file.path)).toContain('tokens.resolver.json')
  })

  test('writes a DESIGN.md for the design-md format, and reads one back', async () => {
    const result = await run(themeTokens(), { format: 'design-md' })
    expect(result.output).toStartWith('---\nversion: alpha\ncolors:\n')
    expect(result.tokenCount).toBe(3)
    const graph = new SceneGraph()
    const imported = await importDesignTokens.execute(new FigmaAPI(graph), {
      files: [{ path: 'DESIGN.md', text: result.output }]
    })
    expect(imported).toMatchObject({ added: 3, collections: ['Design'] })
  })

  test('filters timings and easings by their type', async () => {
    const graph = new SceneGraph()
    const figma = new FigmaAPI(graph)
    const collection = graph.createCollection('Motion')
    graph.createVariable('Fast', 'TIMING', collection.id, 0.15)
    graph.createVariable('Out', 'EASING', collection.id, { easing: 'OUT_CUBIC' })
    expect((await run(figma, { format: 'css', type: 'TIMING' })).output).toBe(
      ':root {\n  --fast: 150ms;\n}\n'
    )
    expect((await run(figma, { format: 'css', type: 'EASING' })).output).toBe(
      ':root {\n  --ease-out: ease-out;\n}\n'
    )
  })

  test('rejects an unknown format', () => {
    expect(() => designToTokens.execute(themeTokens(), { format: 'scss' })).toThrow(
      'Invalid arguments for export_design_tokens'
    )
  })
})
