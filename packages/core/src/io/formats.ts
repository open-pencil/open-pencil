import { findKey } from 'es-toolkit'
import { basename } from 'pathe'
import { filename } from 'pathe/utils'

import { sceneNodeToJSX, selectionToJSX } from '@open-pencil/design-jsx'
import { isDrawIOExportFileName } from '@open-pencil/drawio'
import { SceneGraph, type DocumentKind } from '@open-pencil/scene-graph'

import { layoutAuthoredNodes } from '#core/layout'
import { prepareGraphFonts } from '#core/text/prepare'

import type { DrawIOExportTarget } from './formats/drawio/export'
import { exportFigFile, parseFigFile } from './formats/fig'
import { planExportPDFPages } from './formats/pdf/plan'
import { readPenDocument } from './formats/pen/read'
import type { PPTXExportOptions } from './formats/pptx'
import { rasterFormat } from './formats/raster/adapter'
import { withBooleanOutlines } from './formats/svg/boolean/combine'
import { extractExportGraph } from './subgraph'
import {
  resolveExportNodes,
  resolveExportSlides,
  singleExportNode,
  type ExportNodes
} from './targets'
import type {
  ExportRequest,
  ExportResult,
  FigWriteOptions,
  HTMLExportOptions,
  IOContext,
  IOFormatAdapter,
  IOFormatExportOptions,
  IOFormatSupport,
  SVGExportOptions
} from './types'

/** `graph` with its colors brought into sRGB, loaded on first use: most sessions never need it. */
async function documentInSRGB(graph: SceneGraph) {
  const { graphInSRGB } = await import('./srgb')
  return graphInSRGB(graph)
}

/**
 * The request with its document's colors brought into sRGB, for a format that holds no other,
 * and whether that took a copy, which only a renderer that has not drawn the document may draw.
 */
async function inSRGB(
  request: ExportRequest
): Promise<{ request: ExportRequest; copied: boolean }> {
  const { graph, copied } = await documentInSRGB(request.graph)
  return { request: { ...request, graph }, copied }
}

/** Formats that export a document, page, selection, or single node alike. */
const EXPORT_EVERY_TARGET: IOFormatSupport = {
  exportDocument: true,
  exportPage: true,
  exportSelection: true,
  exportNode: true
}

/** Formats with a size of their own, so no export scale or quality. */
const FIXED_SIZE_EXPORT: IOFormatExportOptions = { scale: false, quality: false }

function lowerExt(name: string): string {
  const match = /\.([^.]+)$/.exec(name.toLowerCase())
  return match?.[1] ?? ''
}

/** The file a document saves as: Figma's `.fig` for a design, `.jam` for a board, `.deck` for slides. */
export const DOCUMENT_EXTENSIONS = {
  design: 'fig',
  board: 'jam',
  slides: 'deck'
} as const satisfies Record<DocumentKind, string>

/** The kind of document a file of this name holds by its extension: `.deck` slides, `.jam` a board, `.fig` a design. */
export function documentKindOfFile(name: string): DocumentKind | undefined {
  const extension = lowerExt(name)
  return findKey(DOCUMENT_EXTENSIONS, (candidate) => candidate === extension)
}

export const figFormat: IOFormatAdapter<'fig'> = {
  id: 'fig',
  label: 'OpenPencil Document',
  role: 'native-document',
  category: 'document',
  extensions: Object.values(DOCUMENT_EXTENSIONS),
  mimeTypes: ['application/octet-stream'],
  support: {
    readDocument: true,
    writeDocument: true,
    exportDocument: true,
    exportPage: true,
    exportSelection: true,
    exportNode: true
  },
  exportOptions: FIXED_SIZE_EXPORT,
  matchesFile(fileName) {
    const ext = lowerExt(fileName)
    return Object.values<string>(DOCUMENT_EXTENSIONS).includes(ext)
  },
  async readDocument(input) {
    const data = input.data.slice().buffer
    const graph = await parseFigFile(data, { populate: 'first-page' })
    return { graph, sourceFormat: 'fig' }
  },
  async writeDocument(graph, options?: FigWriteOptions, context?: IOContext) {
    return writeFig(graph, options, context, options?.thumbnailPageId)
  },
  async exportContent(request, options?: FigWriteOptions, context?: IOContext) {
    // A whole document is written as it is, so one opened from an archive keeps that archive.
    if (request.target.scope === 'document')
      return writeFig(request.graph, options, context, options?.thumbnailPageId, request.fileName)
    const extracted = extractExportGraph(request.graph, request.target)
    return writeFig(
      extracted.graph,
      options,
      context,
      options?.thumbnailPageId ?? extracted.pageId ?? undefined,
      request.fileName
    )
  }
}

/** A `.fig` named as asked, or else after the file it is written to, or else Untitled. */
async function writeFig(
  graph: SceneGraph,
  options: FigWriteOptions | undefined,
  context: IOContext | undefined,
  pageId: string | undefined,
  fileName?: string
): Promise<ExportResult> {
  const data = await exportFigFile(graph, {
    ck: context?.canvasKit,
    renderer: context?.renderer,
    pageId,
    renderHeadlessThumbnail: options?.renderThumbnail ?? false,
    documentName: options?.documentName ?? (fileName && filename(fileName))
  })
  const extension = DOCUMENT_EXTENSIONS[graph.documentKind]
  return { format: 'fig', mimeType: 'application/octet-stream', extension, data }
}

export const penFormat: IOFormatAdapter<'pen'> = {
  id: 'pen',
  label: 'Pencil Document',
  role: 'interchange-document',
  category: 'document',
  extensions: ['pen'],
  mimeTypes: ['application/json', 'text/plain'],
  support: {
    readDocument: true
  },
  laysOutOnRead: true,
  matchesFile(fileName, mimeType) {
    return lowerExt(fileName) === 'pen' || mimeType === 'application/json'
  },
  async readDocument(input, context) {
    return { graph: await readPenDocument(input, context), sourceFormat: 'pen' }
  }
}

export const sketchFormat: IOFormatAdapter<'sketch'> = {
  id: 'sketch',
  label: 'Sketch Document',
  role: 'interchange-document',
  category: 'document',
  extensions: ['sketch'],
  mimeTypes: [],
  support: {
    readDocument: true
  },
  // Text an instance overrides has no saved size, so reading measures it and lays out around it.
  laysOutOnRead: true,
  matchesFile(fileName) {
    return lowerExt(fileName) === 'sketch'
  },
  async readDocument(input) {
    const { readSketchDocument } = await import('./formats/sketch/read')
    return { graph: await readSketchDocument(input), sourceFormat: 'sketch' }
  }
}

export const drawioFormat: IOFormatAdapter<'drawio'> = {
  id: 'drawio',
  label: 'draw.io Diagram',
  role: 'interchange-document',
  category: 'document',
  // draw.io names an editable PNG or SVG export `flow.drawio.png` or `flow.drawio.svg`.
  extensions: ['drawio', 'dio', 'drawio.png', 'drawio.svg'],
  mimeTypes: ['application/vnd.jgraph.mxfile'],
  support: {
    readDocument: true,
    writeDocument: true,
    exportDocument: true,
    exportPage: true,
    exportSelection: true,
    exportNode: true
  },
  exportOptions: FIXED_SIZE_EXPORT,
  laysOutOnRead: true,
  // A draw.io PNG or SVG export opens as its diagram when its name says it is one.
  matchesFile(fileName, mimeType) {
    const ext = lowerExt(fileName)
    return (
      ext === 'drawio' ||
      ext === 'dio' ||
      isDrawIOExportFileName(fileName) ||
      mimeType === 'application/vnd.jgraph.mxfile'
    )
  },
  async readDocument(input) {
    const { readDrawIOBytes } = await import('@open-pencil/drawio')
    const { drawioToSceneGraph } = await import('./formats/drawio')
    const file = readDrawIOBytes(input.data)
    if (!file) throw new Error('This file holds no draw.io diagram')
    if (file.unreadable.length > 0) {
      throw new Error(`Could not read the draw.io pages ${file.unreadable.join(', ')}`)
    }
    const graph = drawioToSceneGraph(file)
    await prepareGraphFonts(
      graph,
      graph.getPages().map((page) => page.id)
    )
    // draw.io stores label text, not the sizes it lays out to.
    layoutAuthoredNodes(
      graph,
      graph.getPages().map((page) => page.id)
    )
    return { graph, sourceFormat: 'drawio' }
  },
  async writeDocument(source) {
    // draw.io holds sRGB colors only.
    const { graph } = await documentInSRGB(source)
    const pageIds = graph.getPages().map((page) => page.id)
    return writeDrawIO(graph, { pageIds })
  },
  // A page or a selection goes as a one-page diagram; the document, every page.
  async exportContent(source) {
    const { request } = await inSRGB(source)
    if (request.target.scope === 'document') {
      const pageIds = request.graph.getPages().map((page) => page.id)
      return writeDrawIO(request.graph, { pageIds })
    }
    const target = resolveExportNodes(request)
    if (!target) throw new Error('Nothing to export')
    return writeDrawIO(request.graph, target)
  }
}

export const mermaidFormat: IOFormatAdapter<'mermaid'> = {
  id: 'mermaid',
  label: 'Mermaid Diagram',
  role: 'interchange-document',
  category: 'document',
  extensions: ['mmd', 'mermaid'],
  mimeTypes: ['text/vnd.mermaid'],
  support: {
    readDocument: true
  },
  laysOutOnRead: true,
  matchesFile(fileName, mimeType) {
    const ext = lowerExt(fileName)
    return ext === 'mmd' || ext === 'mermaid' || mimeType === 'text/vnd.mermaid'
  },
  async readDocument(input) {
    const { detectMermaidDiagram } = await import('@open-pencil/mermaid')
    const text = new TextDecoder().decode(input.data)
    if (!detectMermaidDiagram(text)) throw new Error('This file holds no Mermaid flowchart')
    // Mermaid stores a diagram's structure, which reading lays out with its text measured.
    const { mermaidToSceneGraph } = await import('./formats/mermaid')
    return { graph: await mermaidToSceneGraph(text), sourceFormat: 'mermaid' }
  }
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
    const ext = lowerExt(fileName)
    return ext === 'md' || ext === 'markdown' || mimeType === 'text/markdown'
  },
  exportsNode: (node) => node.type === 'SPEC',
  async readDocument(input) {
    // A Markdown file opens as a spec on a page of its own, named after the file.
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
    return { graph, sourceFormat: 'md' }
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
    const { renderNodePNG } = await import('./formats/raster/adapter')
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

/** Pages or layers as a draw.io file, loading the writer only when one is saved. */
async function writeDrawIO(graph: SceneGraph, target: DrawIOExportTarget): Promise<ExportResult> {
  const { writeDrawIOFile } = await import('@open-pencil/drawio')
  const { sceneGraphToDrawIO } = await import('./formats/drawio')
  const warnings: NonNullable<ExportResult['warnings']> = []
  const rootIds = 'pageIds' in target ? target.pageIds : target.nodeIds
  const diagram = await withBooleanOutlines(graph, rootIds, async (booleanOutlines) =>
    sceneGraphToDrawIO(graph, target, {
      onWarning: (warning) => warnings.push(warning),
      booleanOutlines
    })
  )
  return {
    format: 'drawio',
    mimeType: 'application/vnd.jgraph.mxfile',
    extension: 'drawio',
    data: writeDrawIOFile(diagram),
    encoding: 'utf8',
    ...(warnings.length > 0 ? { warnings } : {})
  }
}

export const pngFormat = rasterFormat('PNG')
export const jpgFormat = rasterFormat('JPG')
export const webpFormat = rasterFormat('WEBP')

export const svgFormat: IOFormatAdapter<'svg'> = {
  id: 'svg',
  label: 'SVG',
  role: 'derived-export',
  category: 'vector',
  extensions: ['svg'],
  mimeTypes: ['image/svg+xml'],
  support: EXPORT_EVERY_TARGET,
  exportOptions: { ...FIXED_SIZE_EXPORT, colorSpace: true },
  async exportContent(request, options?: SVGExportOptions) {
    const target = resolveExportNodes(request)
    if (!target) throw new Error('Nothing to export')
    const { renderNodesToLaidOutSVG } = await import('./formats/svg/text/layout')
    const warnings: NonNullable<ExportResult['warnings']> = []
    const data = await renderNodesToLaidOutSVG(request.graph, target.pageId, target.nodeIds, {
      ...options,
      onWarning: (warning) => {
        warnings.push(warning)
        options?.onWarning?.(warning)
      }
    })
    if (!data) throw new Error('Nothing to export')
    return {
      format: 'svg',
      mimeType: 'image/svg+xml',
      extension: 'svg',
      data,
      encoding: 'utf8',
      ...(warnings.length > 0 ? { warnings } : {})
    }
  }
}

export const pdfFormat: IOFormatAdapter<'pdf'> = {
  id: 'pdf',
  label: 'PDF',
  role: 'derived-export',
  category: 'vector',
  extensions: ['pdf'],
  mimeTypes: ['application/pdf'],
  support: EXPORT_EVERY_TARGET,
  exportOptions: FIXED_SIZE_EXPORT,
  async exportContent(request, _options, context?: IOContext) {
    const specs = planExportPDFPages(request)
    if (!specs) throw new Error('Nothing to export')
    const { exportPDFDocument } = await import('./formats/pdf/document')
    const data = (await exportPDFDocument(request.graph, specs, { renderer: context?.renderer }))
      ?.data
    if (!data) throw new Error('Nothing to export')
    return {
      format: 'pdf',
      mimeType: 'application/pdf',
      extension: 'pdf',
      data
    }
  }
}

/**
 * Every top-level frame becomes a slide, so a PPTX document export spans all
 * pages — the shared resolver only reaches the first one.
 */
function resolvePPTXExportNodes(request: ExportRequest): ExportNodes | null {
  // A deck's slides each become a slide, in the deck's order, skipped ones hidden.
  const slides = resolveExportSlides(request)
  const first = slides?.at(0)
  if (slides && first) return { pageId: first.pageId, nodeIds: slides.map(({ slide }) => slide.id) }
  if (request.target.scope !== 'document') return resolveExportNodes(request)
  const pages = request.graph.getPages()
  if (!pages.length) return null
  return { pageId: pages[0].id, nodeIds: pages.flatMap((page) => page.childIds) }
}

export const pptxFormat: IOFormatAdapter<'pptx'> = {
  id: 'pptx',
  label: 'PowerPoint',
  role: 'derived-export',
  category: 'print',
  extensions: ['pptx'],
  mimeTypes: ['application/vnd.openxmlformats-officedocument.presentationml.presentation'],
  support: EXPORT_EVERY_TARGET,
  exportOptions: FIXED_SIZE_EXPORT,
  async exportContent(source, options?: PPTXExportOptions, context?: IOContext) {
    // PowerPoint holds sRGB colors only.
    const { request, copied } = await inSRGB(source)
    const target = resolvePPTXExportNodes(request)
    if (!target) throw new Error('Nothing to export')
    const { renderNodesToPPTX } = await import('./formats/pptx')
    // A copy's fallback images are drawn by the headless renderer, not the host's.
    const data = await renderNodesToPPTX(request.graph, target.pageId, target.nodeIds, {
      ...options,
      context: copied ? undefined : (options?.context ?? context)
    })
    if (!data) throw new Error('Nothing to export')
    return {
      format: 'pptx',
      mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      extension: 'pptx',
      data
    }
  }
}

export const jsxFormat: IOFormatAdapter<'jsx'> = {
  id: 'jsx',
  label: 'JSX',
  role: 'derived-export',
  category: 'code',
  extensions: ['jsx'],
  mimeTypes: ['text/plain', 'text/jsx'],
  support: {
    exportSelection: true,
    exportNode: true
  },
  exportOptions: FIXED_SIZE_EXPORT,
  async exportContent(request): Promise<ExportResult> {
    const nodeId = singleExportNode(request.target)
    let data = ''
    if (nodeId) {
      data = sceneNodeToJSX(nodeId, request.graph)
    } else if (request.target.scope === 'selection') {
      data = selectionToJSX(request.target.nodeIds, request.graph)
    }
    if (!data) throw new Error('Nothing to export')
    return {
      format: 'jsx',
      mimeType: 'text/plain',
      extension: 'jsx',
      data,
      encoding: 'utf8'
    }
  }
}

export const htmlFormat: IOFormatAdapter<'html'> = {
  id: 'html',
  label: 'HTML',
  role: 'derived-export',
  category: 'code',
  extensions: ['html'],
  mimeTypes: ['text/html'],
  support: EXPORT_EVERY_TARGET,
  exportOptions: FIXED_SIZE_EXPORT,
  async exportContent(request, options?: HTMLExportOptions) {
    const target = resolveExportNodes(request)
    if (!target) throw new Error('Nothing to export')
    const { renderNodesToHTML } = await import('./formats/html')
    const { html, assets } = await renderNodesToHTML(
      request.graph,
      target.nodeIds,
      options,
      request.fileName
    )
    return {
      format: 'html',
      mimeType: 'text/html',
      extension: 'html',
      data: html,
      encoding: 'utf8',
      assets
    }
  }
}

export const tailwindJSXFormat: IOFormatAdapter<'tailwind-jsx'> = {
  id: 'tailwind-jsx',
  label: 'Tailwind JSX',
  role: 'derived-export',
  category: 'code',
  extensions: ['jsx'],
  mimeTypes: ['text/plain', 'text/jsx'],
  support: EXPORT_EVERY_TARGET,
  exportOptions: FIXED_SIZE_EXPORT,
  async exportContent(request) {
    const target = resolveExportNodes(request)
    if (!target) throw new Error('Nothing to export')
    const { sceneNodesToTailwindJSX } = await import('@open-pencil/dom-css/export')
    const { vectorElementWith } = await import('#core/io/formats/html/vectors')
    const data = await withBooleanOutlines(request.graph, target.nodeIds, async (outlines) =>
      sceneNodesToTailwindJSX(request.graph, target.nodeIds, {
        vectorElement: vectorElementWith(outlines)
      })
    )
    if (!data) throw new Error('Nothing to export')
    return {
      format: 'tailwind-jsx',
      mimeType: 'text/plain',
      extension: 'jsx',
      data,
      encoding: 'utf8'
    }
  }
}

export const BUILTIN_IO_FORMATS = [
  figFormat,
  penFormat,
  sketchFormat,
  drawioFormat,
  mermaidFormat,
  markdownFormat,
  specBundleFormat,
  pngFormat,
  jpgFormat,
  webpFormat,
  svgFormat,
  pdfFormat,
  pptxFormat,
  jsxFormat,
  tailwindJSXFormat,
  htmlFormat
] as const satisfies readonly IOFormatAdapter[]

export type BuiltinIOFormatId = (typeof BUILTIN_IO_FORMATS)[number]['id']
