import type { CanvasKit } from '@open-pencil/canvaskit'
import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'

import type { SkiaRenderer } from '#core/canvas/renderer/skia'
import {
  installTextBaselineMeasurer,
  installTextMeasurer,
  type TextMeasurer
} from '#core/layout/text-measurement'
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
 * The editors whose documents hold `node`: the one holding the layer itself, or, for a copy of it
 * as layout measures, every one holding a layer with its id, as a recovered copy beside its
 * original does, since the copy does not say which it came from.
 */
function ownersOf(node: SceneNode): MeasuringEditor[] {
  const byId: MeasuringEditor[] = []
  for (const editor of openEditors()) {
    const own = editor.graph().getNode(node.id)
    if (own === node) return [editor]
    if (own) byId.push(editor)
  }
  return byId
}

/** A renderer that can measure text, from any open editor's canvas. */
function anyRenderer(): SkiaRenderer | null {
  for (const editor of openEditors()) {
    const renderer = editor.renderer()
    if (renderer) return renderer
  }
  return null
}

/** The renderer measuring `node`: its own document's canvas, or another while it has none. */
function rendererFor(node: SceneNode): SkiaRenderer | null {
  return ownersOf(node)[0]?.renderer() ?? anyRenderer()
}

/**
 * Measures `node` in each document holding it, so whichever one a copy came from holds the text
 * until its fonts are ready and lays it out again; the others lay out a layer they hold anyway.
 */
function measureInOwners(node: SceneNode, maxWidth?: number): ReturnType<TextMeasurer> {
  const owners = ownersOf(node)
  if (owners.length === 0) return anyRenderer()?.measureTextNode(node, maxWidth) ?? null
  let size: ReturnType<TextMeasurer> | undefined
  for (const owner of owners) {
    const renderer = owner.renderer() ?? anyRenderer()
    if (!renderer) continue
    const measured = owner.measure(renderer, node, maxWidth)
    size ??= measured
  }
  return size ?? null
}

/** Layout measures text while any canvas can, and estimates it while none is open. */
function installMeasurersWhileACanvasCanMeasure() {
  const canMeasure = anyRenderer() !== null
  if (canMeasure && !uninstallMeasurers) {
    const uninstall = [
      installTextMeasurer(measureInOwners),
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
