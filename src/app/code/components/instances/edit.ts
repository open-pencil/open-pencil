import { omit, pick } from 'es-toolkit'
import * as v from 'valibot'

import type { Editor } from '@open-pencil/core'
import { setCodeInstanceLayers } from '@open-pencil/core/code-components'
import { computeAllLayouts } from '@open-pencil/core/layout'
import {
  codeComponentKey,
  codeComponentSchema,
  codePropControls,
  codeSlotBoxes,
  readCodeComponent,
  withCodeComponent,
  withCodeSlot,
  type CodeComponent
} from '@open-pencil/scene-graph/code-components'
import { deleteKeepingUsedMainComponents } from '@open-pencil/scene-graph/instances'

import {
  assertEditable,
  componentChanges,
  recordRedraw
} from '@/app/code/components/instances/turns'
import { hostNameOf, renderedLayers } from '@/app/code/components/render'

/** The newest change of each run of typing, by instance and the run's key. */
const typedTurns = new Map<string, number>()

/**
 * Renders a code instance again as the component `change` makes of the one it has once its turn
 * comes, and replaces its sublayers, as one undo step.
 */
async function changeCodeInstance(
  editor: Editor,
  id: string,
  label: string,
  change: (component: CodeComponent) => CodeComponent,
  coalesceKey?: string
): Promise<void> {
  assertEditable(editor)
  const graph = editor.graph
  const run = coalesceKey ? `${id}:${coalesceKey}` : undefined
  const turn = run ? (typedTurns.get(run) ?? 0) + 1 : 0
  if (run) typedTurns.set(run, turn)
  await componentChanges.run(async () => {
    // Typed past while it waited: the later change renders what the field holds now.
    if (run && typedTurns.get(run) !== turn) return
    if (run) typedTurns.delete(run)
    for (let attempt = 0; attempt < MAX_CHANGE_ATTEMPTS; attempt++) {
      // Another document, as a reload of the same file, has layers of the same ids.
      if (editor.graph !== graph) return
      const before = graph.getNode(id)
      const current = before && readCodeComponent(before)
      if (!current) throw new Error('The layer is not a code instance')
      const component = v.parse(codeComponentSchema, change(current))
      const slots = codeSlotBoxes(graph, id)
      const host = await hostNameOf(component)
      const render = await renderedLayers(component, slots)
      if (editor.graph !== graph) return
      assertEditable(editor)
      // The settings name another project now: its host renders the change, not the one left.
      if ((await hostNameOf(component)) !== host) continue
      const instance = graph.getNode(id)
      const now = instance && readCodeComponent(instance)
      // Deleted while its component rendered.
      if (!instance || !now) return
      // Its component changed meanwhile, as by undo: the change is made to what it is now.
      if (codeComponentKey(now) !== codeComponentKey(current)) continue
      recordRedraw(
        editor,
        { label, selection: 'keep', ownStep: true, coalesceKey },
        (instanceId) => instanceId === id,
        () => {
          graph.updateNode(id, { pluginData: withCodeComponent(instance, component) })
          // Slot content resized meanwhile leaves it stale, and it is drawn again.
          setCodeInstanceLayers(graph, id, render, codeComponentKey(component, slots))
          const pageId = graph.pageOf(id)
          if (pageId) computeAllLayouts(graph, pageId)
        }
      )
      return
    }
    throw new Error('The component kept changing while it rendered; the change was not made')
  })
}

/** How often a change is made again to a component that changed while it rendered. */
const MAX_CHANGE_ATTEMPTS = 3

function changeCodeInstanceProps(
  editor: Editor,
  id: string,
  change: (props: CodeComponent['props']) => CodeComponent['props'],
  coalesceKey?: string
): Promise<void> {
  return changeCodeInstance(
    editor,
    id,
    'Change component props',
    (component) => ({ ...component, props: change(component.props) }),
    coalesceKey
  )
}

/**
 * Renders a code instance again from `source` in place of its component's, and keeps it as the
 * component's source once it renders; source that fails to compile or render leaves the instance
 * as it is and rejects with why.
 */
export function setCodeInstanceSource(editor: Editor, id: string, source: string): Promise<void> {
  return changeCodeInstance(editor, id, 'Change component source', (component) => ({
    ...component,
    source
  }))
}

/** Renders a code instance again with `props` in place of those it has. */
export function setCodeInstanceProps(
  editor: Editor,
  id: string,
  props: CodeComponent['props']
): Promise<void> {
  return changeCodeInstanceProps(editor, id, () => props)
}

/**
 * Sets one prop of a code instance and renders it again; `undefined` takes the prop off, which
 * leaves the component its default. Calls that share a `coalesceKey`, as a field's while someone
 * types, make one undo step together, and only the newest of those waiting renders.
 */
export function setCodeInstanceProp(
  editor: Editor,
  id: string,
  name: string,
  value: unknown,
  coalesceKey?: string
): Promise<void> {
  return changeCodeInstanceProps(
    editor,
    id,
    (props) => (value === undefined ? omit(props, [name]) : { ...props, [name]: value }),
    coalesceKey
  )
}

/**
 * Takes off every prop a code instance sets that its component does not require, so the component
 * renders with its defaults.
 */
export function resetCodeInstanceProps(editor: Editor, id: string): Promise<void> {
  const node = editor.graph.getNode(id)
  const required = node
    ? codePropControls(node).flatMap((control) => (control.required ? [control.name] : []))
    : []
  return changeCodeInstanceProps(editor, id, (props) => pick(props, required))
}

/** Deletes the layers that are content of `slot` of a code instance, as one undo step. */
export function clearCodeSlot(editor: Editor, instanceId: string, slot: string): void {
  editor.recordEdit({ label: 'Delete slot content', selection: 'clear' }, () => {
    const content = codeSlotBoxes(editor.graph, instanceId).filter((box) => box.slot === slot)
    deleteKeepingUsedMainComponents(
      editor.graph,
      content.map((box) => box.id)
    )
  })
}

/** The size of a frame added as slot content, before it is given layers. */
const NEW_SLOT_FRAME = { width: 120, height: 40 }

/**
 * Adds an empty frame to a code instance as content of `slot` and selects it; the id of the
 * frame. The component gives it a place when the instance is drawn again, within the same step.
 */
export function addCodeSlotFrame(editor: Editor, instanceId: string, slot: string): string {
  return editor.recordEdit({ label: 'Add slot content', selection: 'restore' }, () => {
    const frame = editor.graph.createNode('FRAME', instanceId, {
      name: slot,
      ...NEW_SLOT_FRAME,
      fills: [],
      clipsContent: false
    })
    editor.graph.updateNode(frame.id, { pluginData: withCodeSlot(frame, slot) })
    editor.select([frame.id])
    return frame.id
  })
}
