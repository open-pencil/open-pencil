import type { CanvasKit } from '@open-pencil/canvaskit'
import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { installBooleanMeasurer } from '@open-pencil/scene-graph/group-bounds'

import { measureBooleanResult } from '#core/canvas/boolean'
import type { SkiaRenderer } from '#core/canvas/renderer/skia'
import {
  installTextBaselineMeasurer,
  installTextMeasurer,
  textMeasuredGraph,
  type TextMeasurer
} from '#core/layout/text/measurement'
import { TextEditor } from '#core/text/editor'
import { installTextInkMeasurer } from '#core/text/ink'

/** Measures `node` with `renderer` for its editor's layout, holding text whose fonts are not ready. */
type RendererTextMeasurer = (
  renderer: SkiaRenderer,
  node: SceneNode,
  maxWidth?: number
) => ReturnType<TextMeasurer>

/** An open editor's part in measuring text: its document, its canvas, and how it measures. */
interface MeasuringEditor {
  graph: () => SceneGraph
  renderer: () => SkiaRenderer | null
  measure: RendererTextMeasurer
}

/**
 * Every open editor, held weakly so one never disposed is not kept alive. Layout measures text
 * from any document through one measurer, which hands each text to the editor whose document
 * holds it: text in a document in a background tab, which has no canvas, waits for its fonts in
 * that document, not in the one whose canvas measured it last.
 */
const editors = new Set<WeakRef<MeasuringEditor>>()
let uninstallMeasurers: (() => void) | null = null

function* openEditors(): Generator<MeasuringEditor> {
  for (const ref of editors) {
    const editor = ref.deref()
    if (editor) yield editor
    else editors.delete(ref)
  }
}

/**
 * The editor whose document holds `node`: the one whose layout or text sizing is measuring it,
 * which knows the document a copy of a layer came from. Outside them, the one holding the layer
 * itself or, for a copy, the one document holding a layer with its id; a copy whose id several
 * documents hold, as a recovered copy beside its original, has none.
 */
function ownerOf(node: SceneNode): MeasuringEditor | undefined {
  const measured = textMeasuredGraph()
  let byId: MeasuringEditor | undefined
  let shared = false
  for (const editor of openEditors()) {
    const graph = editor.graph()
    if (measured) {
      if (graph === measured) return editor
      continue
    }
    const own = graph.getNode(node.id)
    if (own === node) return editor
    if (!own) continue
    shared ||= byId !== undefined
    byId ??= editor
  }
  return shared ? undefined : byId
}

/** A renderer that can measure text, from any open editor's canvas. */
function anyRenderer(): SkiaRenderer | null {
  for (const editor of openEditors()) {
    const renderer = editor.renderer()
    if (renderer) return renderer
  }
  return null
}

/** The renderer measuring `graph`: its own editor's canvas, or another while it has none. */
function rendererForGraph(graph: SceneGraph): SkiaRenderer | null {
  for (const editor of openEditors()) {
    if (editor.graph() === graph) return editor.renderer() ?? anyRenderer()
  }
  return anyRenderer()
}

/** The renderer measuring `node`: its own document's canvas, or another while it has none. */
function rendererFor(node: SceneNode): SkiaRenderer | null {
  return ownerOf(node)?.renderer() ?? anyRenderer()
}

/**
 * Measures `node` in its document, which holds it until its fonts are ready; text no one open
 * document holds is measured with any canvas and waits nowhere.
 */
function measureInOwner(node: SceneNode, maxWidth?: number): ReturnType<TextMeasurer> {
  const owner = ownerOf(node)
  const renderer = owner?.renderer() ?? anyRenderer()
  if (!renderer) return null
  return owner ? owner.measure(renderer, node, maxWidth) : renderer.measureTextNode(node, maxWidth)
}

/**
 * Layout measures text, and group fits booleans' results, while any canvas can; while none is
 * open, text is estimated and booleans fit their operands.
 */
function installMeasurersWhileACanvasCanMeasure() {
  const canMeasure = anyRenderer() !== null
  if (canMeasure && !uninstallMeasurers) {
    const uninstall = [
      installTextMeasurer(measureInOwner),
      installTextInkMeasurer((node) => {
        const renderer = rendererFor(node)
        return typeof renderer?.measureTextInk === 'function'
          ? renderer.measureTextInk(node)
          : undefined
      }),
      installTextBaselineMeasurer((node) => {
        const renderer = rendererFor(node)
        return typeof renderer?.measureTextBaseline === 'function'
          ? renderer.measureTextBaseline(node)
          : undefined
      }),
      // Group fits anywhere, the instance sync and document loads included, size booleans to
      // their results, as the canvas draws them.
      installBooleanMeasurer((graph, node) => {
        const renderer = rendererForGraph(graph)
        return renderer ? measureBooleanResult(renderer, graph, node) : null
      })
    ]
    uninstallMeasurers = () => uninstall.forEach((release) => release())
  } else if (!canMeasure && uninstallMeasurers) {
    uninstallMeasurers()
    uninstallMeasurers = null
  }
}

/**
 * The canvases drawing an editor's document: the CanvasKit they share, each canvas's renderer,
 * the one the editor measures with, and the text editor built on CanvasKit. Layout measures the
 * document's text with its current renderer through `measureText`, or, while it has none, with
 * another editor's. `onFirstCanvas` runs once the editor's first renderer measures text, as a page
 * shown before then needs laying out.
 */
export function createCanvasRenderers(
  measureText: RendererTextMeasurer,
  getGraph: () => SceneGraph,
  onFirstCanvas: () => void = () => undefined
) {
  let ck: CanvasKit | null = null
  let current: SkiaRenderer | null = null
  const renderers = new Set<SkiaRenderer>()
  let textEditor: TextEditor | null = null
  const measuring: MeasuringEditor = {
    graph: getGraph,
    // A renderer that cannot measure text, as in tests, leaves layout estimating it.
    renderer: () => (current && typeof current.measureTextNode === 'function' ? current : null),
    measure: measureText
  }
  const registration = new WeakRef(measuring)
  editors.add(registration)

  function setCanvasKit(canvasKit: CanvasKit, renderer: SkiaRenderer) {
    ck = canvasKit
    const first = renderers.size === 0
    renderers.add(renderer)
    textEditor ??= new TextEditor(canvasKit)
    current = renderer
    installMeasurersWhileACanvasCanMeasure()
    if (first) onFirstCanvas()
  }

  function removeCanvasRenderer(renderer: SkiaRenderer) {
    renderers.delete(renderer)
    if (current === renderer) current = renderers.values().next().value ?? null
    installMeasurersWhileACanvasCanMeasure()
  }

  /** Leaves text measurement, as the editor closes. */
  function releaseTextMeasurer() {
    current = null
    editors.delete(registration)
    installMeasurersWhileACanvasCanMeasure()
  }

  return {
    /** Every attached renderer, live: the set itself, not a copy. */
    renderers,
    getCk: () => ck,
    getRenderer: () => current,
    /** The renderer measuring this document's text: its own, or another canvas's while it has none. */
    getMeasuringRenderer: () => measuring.renderer() ?? anyRenderer(),
    getTextEditor: () => textEditor,
    setCanvasKit,
    removeCanvasRenderer,
    releaseTextMeasurer
  }
}
