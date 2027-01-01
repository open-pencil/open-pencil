import type { EditorUndoEntry } from '@open-pencil/core'
import type { ComponentStyling } from '@open-pencil/dom-css/export'
import type { SceneGraph } from '@open-pencil/scene-graph'
import type { UndoStacks } from '@open-pencil/scene-graph/undo'
import { errorMessage } from '@open-pencil/std/errors'

import { loadHTMLImporter } from '@/app/document/io/importer'
import type { EditorStore } from '@/app/editor/active-store'
import { appliesFontTracking, genericFontFamily } from '@/app/editor/fonts'

export type DOMCodeSession = {
  originalGraph: SceneGraph
  originalPageId: string
  /** The document's history, set aside while previews replace the document, which drops it. */
  originalHistory: UndoStacks<EditorUndoEntry>
  previewGraph: SceneGraph | null
  previewPageId: string | null
}

export function createDOMCodeSession(store: EditorStore): DOMCodeSession {
  const { undo, redo, trimmedId } = store.undo.stacks
  return {
    originalGraph: store.graph,
    originalPageId: store.state.currentPageId,
    originalHistory: { undo: [...undo], redo: [...redo], trimmedId },
    previewGraph: null,
    previewPageId: null
  }
}

/** Every class the markup names, which Tailwind builds its utilities for. */
function classNames(html: string): string[] {
  const parsed = new DOMParser().parseFromString(html, 'text/html')
  return [...parsed.querySelectorAll('[class]')].flatMap((element) => [...element.classList])
}

/** Tailwind's own stylesheet, loaded with the first Tailwind preview rather than with the app. */
async function loadTailwindStylesheet(): Promise<string> {
  const { default: css } = await import('tailwindcss/index.css?raw')
  return css
}

async function designDocument(source: string, styling: ComponentStyling) {
  const { browserHTMLToDesignDocument, browserTailwindHTMLToDesignDocument } =
    await loadHTMLImporter()
  if (styling === 'css') return browserHTMLToDesignDocument(source)
  return browserTailwindHTMLToDesignDocument(source, classNames(source), {
    loadStylesheet: loadTailwindStylesheet
  })
}

export async function previewDOMCode(
  store: EditorStore,
  session: DOMCodeSession,
  source: string,
  styling: ComponentStyling
): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const { sceneGraphFromStyledHTML } = await loadHTMLImporter()
    const graph = await sceneGraphFromStyledHTML(await designDocument(source, styling), {
      pageName: 'Code preview',
      genericFamily: genericFontFamily,
      fontTracking: appliesFontTracking
    })
    const pageId = graph.getPages()[0]?.id ?? graph.rootId
    session.previewGraph = graph
    session.previewPageId = pageId
    store.replaceGraph(graph)
    return { ok: true }
  } catch (error) {
    return { ok: false, error: errorMessage(error) }
  }
}

/** Opens the document the session started from again, with its history. */
function restoreOriginal(store: EditorStore, session: DOMCodeSession): void {
  store.replaceGraph(session.originalGraph)
  store.undo.load(session.originalHistory)
}

export function resetDOMCodePreview(store: EditorStore, session: DOMCodeSession): void {
  restoreOriginal(store, session)
  void store.switchPage(session.originalPageId)
  session.previewGraph = null
  session.previewPageId = null
}

/**
 * Makes the previewed document the open one, as one undo step: the editor goes back to the
 * document it had, with its history, and its pages give way to the preview's page.
 */
export function commitDOMCodeSession(store: EditorStore, session: DOMCodeSession): void {
  const preview = session.previewGraph
  const previewPageId = session.previewPageId
  if (!preview || !previewPageId) return
  restoreOriginal(store, session)
  const graph = store.graph
  // Made from the page the session started on, which undo opens again with the pages it restores.
  store.recordEdit({ label: 'Edit HTML/CSS', pageId: session.originalPageId }, () => {
    // The copied colours are in the preview's profile, so the document takes it, as it did when
    // the preview replaced it; the step records the profile with the rest.
    graph.documentColorSpace = preview.documentColorSpace
    for (const [hash, bytes] of preview.images) graph.images.set(hash, bytes)
    adoptRecords(preview.variableCollections, graph.variableCollections, (id) =>
      graph.willChangeCollection(id)
    )
    adoptRecords(preview.variables, graph.variables, (id) => graph.willChangeVariable(id))
    copySubtree(preview, graph, previewPageId, graph.rootId)
    for (const page of graph.getPages(true)) {
      if (page.id !== previewPageId && !page.internalOnly) graph.deleteNode(page.id)
    }
  })
  void store.switchPage(previewPageId)
}

/** Copies records `source` holds into `target`, reporting each before it is written. */
function adoptRecords<T>(
  source: ReadonlyMap<string, T>,
  target: Map<string, T>,
  willChange: (id: string) => void
): void {
  for (const [id, record] of source) {
    willChange(id)
    target.set(id, structuredClone(record))
  }
}

/** Copies the layer `id` of `source`, with its layers, into `target` under `parentId`. */
function copySubtree(source: SceneGraph, target: SceneGraph, id: string, parentId: string): void {
  const node = source.getNode(id)
  if (!node) return
  const { parentId: _parentId, childIds, ...fields } = structuredClone(node)
  target.createNode(node.type, parentId, { ...fields, childIds: [] })
  for (const childId of childIds) copySubtree(source, target, childId, id)
}
