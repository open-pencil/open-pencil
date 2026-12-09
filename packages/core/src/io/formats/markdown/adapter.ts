import { basename } from 'pathe'

import { SceneGraph } from '@open-pencil/scene-graph'

import { singleExportNode } from '#core/io/targets'
import type { ExportResult, IOFormatAdapter, ReadDocumentInput } from '#core/io/types'

/** A Markdown file as a document: a spec on a page of its own, both named after the file. */
async function readMarkdownSpec(input: ReadDocumentInput): Promise<SceneGraph> {
  const graph = new SceneGraph()
  const page = graph.getPages().at(0)
  if (!page) throw new Error('A new document has no page')
  // A command-line tool names the file by its path; only the file's own name is the title.
  const title = input.name ? basename(input.name).replace(/\.(md|markdown)$/i, '') : undefined
  if (title) graph.updateNode(page.id, { name: title })
  // Drawn, its fonts prepared, and laid out, as a script's spec is.
  const { createSpec } = await import('#core/openpencil-api/specs')
  const spec = await createSpec(graph, page.id, new TextDecoder().decode(input.data))
  if (title) graph.updateNode(spec.id, { name: title })
  return graph
}

export const markdownFormat: IOFormatAdapter<'md'> = {
  id: 'md',
  label: 'Markdown',
  role: 'interchange-document',
  category: 'document',
  extensions: ['md', 'markdown'],
  mimeTypes: ['text/markdown'],
  support: {
    readDocument: true,
    exportSelection: true,
    exportNode: true
  },
  laysOutOnRead: true,
  matchesFile(fileName, mimeType) {
    return /\.(md|markdown)$/i.test(fileName) || mimeType === 'text/markdown'
  },
  exportsNode: (node) => node.type === 'SPEC',
  async readDocument(input) {
    return { graph: await readMarkdownSpec(input), sourceFormat: 'md' }
  },
  async exportContent(request): Promise<ExportResult> {
    const nodeId = singleExportNode(request.target)
    const node = nodeId ? request.graph.getNode(nodeId) : undefined
    if (node?.type !== 'SPEC') throw new Error('Only a spec exports as Markdown')
    const { readSpecMarkdown } = await import('#core/specs')
    return {
      format: 'md',
      mimeType: 'text/markdown',
      extension: 'md',
      data: await readSpecMarkdown(request.graph, node),
      encoding: 'utf8'
    }
  }
}

/**
 * DESIGN.md: a design system as Markdown whose front matter holds its tokens, named by its file
 * name, as README.md is. It opens as Markdown does, as a spec, with its tokens imported as
 * variables and text styles; a spec exports with the document's tokens in its front matter.
 */
export const designMarkdownFormat: IOFormatAdapter<'design-md'> = {
  id: 'design-md',
  label: 'DESIGN.md',
  role: 'interchange-document',
  category: 'document',
  extensions: ['md'],
  mimeTypes: ['text/markdown'],
  support: {
    readDocument: true,
    exportSelection: true,
    exportNode: true
  },
  laysOutOnRead: true,
  matchesFile: (fileName) => basename(fileName).toLowerCase() === 'design.md',
  exportsNode: (node) => node.type === 'SPEC',
  async readDocument(input) {
    const [graph, { readTokenSources }, tokens] = await Promise.all([
      readMarkdownSpec(input),
      import('#core/io/formats/design-md'),
      import('#core/io/formats/design-tokens')
    ])
    const text = new TextDecoder().decode(input.data)
    const bundle = await readTokenSources([{ path: input.name ?? 'DESIGN.md', text }])
    const page = graph.getPages().at(0)
    if (page) {
      const options = tokens.defaultTokenImportOptions(graph, bundle)
      tokens.importTokensIntoGraph(graph, page.id, tokens.planTokenImport(graph, bundle, options))
    }
    return { graph, sourceFormat: 'design-md' }
  },
  async exportContent(request): Promise<ExportResult> {
    const nodeId = singleExportNode(request.target)
    const node = nodeId ? request.graph.getNode(nodeId) : undefined
    if (node?.type !== 'SPEC') throw new Error('Only a spec exports as DESIGN.md')
    const [{ readSpecMarkdown }, { writeDesignMarkdown }] = await Promise.all([
      import('#core/specs'),
      import('#core/io/formats/design-md')
    ])
    const { markdown } = await writeDesignMarkdown(request.graph, {
      markdown: await readSpecMarkdown(request.graph, node)
    })
    return {
      format: 'design-md',
      mimeType: 'text/markdown',
      extension: 'md',
      data: markdown,
      encoding: 'utf8'
    }
  }
}

/**
 * A spec as a bundle `@open-pencil/comark` renders outside the editor: its Markdown with the token
 * values, token tables, and instance images only this document knows.
 */
export const specBundleFormat: IOFormatAdapter<'spec'> = {
  id: 'spec',
  label: 'Spec bundle',
  role: 'derived-export',
  category: 'document',
  extensions: ['spec.json'],
  mimeTypes: ['application/json'],
  support: {
    exportSelection: true,
    exportNode: true
  },
  exportsNode: (node) => node.type === 'SPEC',
  async exportContent(request, _options, context): Promise<ExportResult> {
    const nodeId = singleExportNode(request.target)
    const node = nodeId ? request.graph.getNode(nodeId) : undefined
    if (node?.type !== 'SPEC') throw new Error('Only a spec exports as a spec bundle')
    const { exportSpecBundle } = await import('#core/specs/bundle')
    const { renderNodePNG } = await import('#core/io/formats/raster/adapter')
    const bundle = await exportSpecBundle(request.graph, node, (layerId) =>
      renderNodePNG(request.graph, layerId, 2, context)
    )
    return {
      format: 'spec',
      mimeType: 'application/json',
      extension: 'spec.json',
      data: `${JSON.stringify(bundle, null, 2)}\n`,
      encoding: 'utf8'
    }
  }
}
