import { uniq } from 'es-toolkit'

import type { Editor, EditorUndoStep } from '@open-pencil/core'
import {
  setCodeInstanceLayers,
  staleCodeInstances,
  type CodeComponentRender
} from '@open-pencil/core/code-components'
import { computeAllLayouts } from '@open-pencil/core/layout'
import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import {
  codeComponentKey,
  codeInstanceKey,
  codeSlotBoxes,
  readCodeComponent
} from '@open-pencil/scene-graph/code-components'
import { errorMessage } from '@open-pencil/std/errors'

import { componentChanges, recordRedraw } from '@/app/code/components/instances/turns'
import { projectCodeInstances } from '@/app/code/components/project/follow'
import { renderedLayers } from '@/app/code/components/render'

/** How stale code instances are drawn again. */
export interface DrawStaleOptions {
  /** The step the redraw answers, which it joins; without one it is a step of its own. */
  joinStep?: EditorUndoStep
  /** Instances to leave, as those whose component failed with what they have now. */
  skip?: (instance: SceneNode) => boolean
  /**
   * Draws every component of a project again, stale or not: its files changed, which nothing in
   * the document says.
   */
  project?: boolean
  /**
   * The document is being opened: drawing it is part of showing it, not an edit to undo, which
   * would leave its components empty.
   */
  opening?: boolean
  /** Ends the drawing between components once aborted; what has rendered by then is dropped. */
  signal?: AbortSignal
  /** The one page whose instances are drawn, as the page about to be shown; every page without. */
  pageId?: string
}

/** A code instance whose component failed to render, and why. */
export interface CodeInstanceFailure {
  id: string
  /** The `codeComponentKey` of what failed to render, which the instance may no longer have. */
  key: string
  message: string
}

/**
 * Draws again every code instance of the document whose sublayers are not drawn from the
 * component, props, and slot content it has: one made where components cannot render, or whose
 * slot content changed size. An instance whose component fails to render is left as it is and
 * returned with why.
 */
export function drawStaleCodeInstances(
  editor: Editor,
  options: DrawStaleOptions = {}
): Promise<CodeInstanceFailure[]> {
  return drawingTurn(options.signal, async () => {
    const failures = new Map<string, CodeInstanceFailure>()
    // A component that is slot content of another changes that one's slot when it is drawn.
    let again: readonly string[] = []
    for (let pass = 0; pass < MAX_DRAW_PASSES; pass++) {
      if (options.signal?.aborted) break
      const drawn = await drawStalePass(
        editor,
        {
          ...options,
          // A project's components are all drawn once; what that makes stale follows as usual.
          project: options.project === true && pass === 0,
          skip: (instance) => failures.has(instance.id) || (options.skip?.(instance) ?? false)
        },
        again
      )
      for (const failure of drawn.failures) failures.set(failure.id, failure)
      again = drawn.skipped
      if (!drawn.changed) break
    }
    return [...failures.values()]
  })
}

/**
 * Runs `draw` once its turn among the changes to components comes. One cancelled while it waits,
 * as for a page no longer about to be shown, gives its turn up and draws nothing.
 */
async function drawingTurn(
  signal: AbortSignal | undefined,
  draw: () => Promise<CodeInstanceFailure[]>
): Promise<CodeInstanceFailure[]> {
  try {
    return await componentChanges.run(draw, signal)
  } catch (error) {
    if (signal?.aborted) return []
    throw error
  }
}

/** How deep code components nest as each other's slot content before drawing stops following. */
const MAX_DRAW_PASSES = 4

/** What one pass of drawing did. */
interface DrawnPass {
  /** Whether any instance was drawn, or is to be tried again. */
  changed: boolean
  /** The instances whose component failed. */
  failures: CodeInstanceFailure[]
  /**
   * The instances that changed while they rendered, which the next pass draws whether or not
   * they are stale: one of a project that changed back to what it was has layers from before the
   * project's files changed.
   */
  skipped: string[]
}

/** The instances a pass draws: every one of a project's or the stale ones, and those in `again`. */
function instancesToDraw(
  graph: SceneGraph,
  options: DrawStaleOptions,
  again: readonly string[]
): SceneNode[] {
  const found = options.project ? projectCodeInstances(graph) : staleCodeInstances(graph)
  const all = uniq([...found, ...again.flatMap((id) => graph.getNode(id) ?? [])])
  const { pageId } = options
  return pageId === undefined ? all : all.filter((node) => graph.pageOf(node.id) === pageId)
}

/** Draws the instances stale now, and those in `again`. */
async function drawStalePass(
  editor: Editor,
  options: DrawStaleOptions,
  again: readonly string[]
): Promise<DrawnPass> {
  const graph = editor.graph
  const drawn = new Map<string, { render: CodeComponentRender; key: string }>()
  const failures: CodeInstanceFailure[] = []
  const skipped: string[] = []
  for (const instance of instancesToDraw(graph, options, again)) {
    if (options.signal?.aborted) return { changed: false, failures, skipped }
    const component = readCodeComponent(instance)
    if (!component || options.skip?.(instance)) continue
    const slots = codeSlotBoxes(graph, instance.id)
    const key = codeComponentKey(component, slots)
    try {
      drawn.set(instance.id, { render: await renderedLayers(component, slots), key })
    } catch (error) {
      failures.push({ id: instance.id, key, message: `${instance.name}: ${errorMessage(error)}` })
    }
  }
  // Another document opened while these rendered, or what asked for them was cancelled.
  if (drawn.size === 0 || editor.graph !== graph || options.signal?.aborted) {
    return { changed: false, failures, skipped }
  }
  const draw = () => {
    const pages = new Set<string>()
    for (const [id, { render, key }] of drawn) {
      const instance = graph.getNode(id)
      if (!instance) continue
      // Changed since it rendered: the next pass draws what it has by then.
      if (codeInstanceKey(graph, instance) !== key) {
        skipped.push(id)
        continue
      }
      setCodeInstanceLayers(graph, id, render)
      const page = graph.pageOf(id)
      if (page) pages.add(page)
    }
    for (const pageId of pages) computeAllLayouts(graph, pageId)
  }
  if (options.opening) {
    editor.asHost(draw)
    return { changed: true, failures, skipped }
  }
  const step = options.joinStep ? { joinStep: options.joinStep } : { ownStep: true }
  recordRedraw(
    editor,
    { label: 'Draw components', selection: 'keep', ...step },
    (instanceId) => drawn.has(instanceId),
    draw
  )
  return { changed: true, failures, skipped }
}
