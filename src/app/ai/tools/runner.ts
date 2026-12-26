import {
  executeAtomicTool,
  executeSlotClaimingTool,
  isEmptyDocumentChange,
  type AtomicToolOptions,
  type DocumentChange
} from '@open-pencil/core'
import { graphOf, SlotClaimError } from '@open-pencil/core/figma-api'
import type { FigmaAPI } from '@open-pencil/core/figma-api'
import {
  isAtomicTool,
  setWebPageImporter,
  toolChangesDocument,
  toolFailure,
  type ToolDef
} from '@open-pencil/core/tools'

import {
  AI_UNDO_PREFIX,
  markRunChange,
  moveRunToPage,
  recordRunBaseline,
  recordRunUndoEntry,
  type Run
} from '@/app/ai/reply/run'
import {
  AUTOMATION_UNDO_LABEL,
  DOCUMENT_REPLACED,
  loadAtomicToolFonts,
  recordAgentEdit
} from '@/app/automation/execution/editor'
import { acquireDocumentEdit } from '@/app/automation/execution/lock'
import { appWebPageImporter } from '@/app/document/io/url/layers'
import type { EditorStore } from '@/app/editor/active-store'

import { recordToolChange } from './changes/capture'

// `import_web_page` reads pages as File › Open from URL does, for every client's calls.
setWebPageImporter(appWebPageImporter)

/** Ends a recorded edit whose tool answered with an error, so the edit is rolled back. */
class ToolAnsweredError extends Error {
  constructor() {
    super('The tool answered with an error')
    this.name = 'ToolAnsweredError'
  }
}

/** Whether a tool answered with an error rather than throwing it. */
export function isToolError(result: unknown): result is { error: unknown } {
  return typeof result === 'object' && result !== null && 'error' in result
}

/** The reply a call belongs to: its run, and the call's id in the reply's transcript. */
export interface ReplyCall {
  run: Run
  toolCallId: string
}

/** One call of an OpenPencil tool, from the built-in chat, a coding agent, or another client. */
export interface EditorToolCall {
  store: EditorStore
  figma: FigmaAPI
  def: ToolDef
  args: Record<string, unknown>
  /** The chat reply the call belongs to; a call from an outside client belongs to none. */
  reply?: ReplyCall | null
  /** What a call outside a reply labels its undo entry with, such as `Agent` or `WebMCP`. */
  source?: string
  signal?: AbortSignal
  /** False once the call's document closed, so a late edit is not drawn. */
  isLive?: () => boolean
}

/**
 * The layer a slow edit works on, such as the one an image is generated into, which pulses on
 * the canvas until the call ends. Quick edits end within a frame, so they get none.
 */
function workingLayerId(call: EditorToolCall): string | undefined {
  const { figma, def, args } = call
  if (def.execution.kind !== 'async' || !toolChangesDocument(def)) return undefined
  return typeof args.id === 'string' && figma.getNodeById(args.id) ? args.id : undefined
}

export const STOPPED_BEFORE_CALL = 'Stopped before this call ran; nothing was changed.'

/**
 * The page a call writes to: a parent or a replaced layer on another page puts the new layers
 * there, so that page lays out, loads their fonts, and records the change.
 */
function writtenPageId(figma: FigmaAPI, args: Record<string, unknown>): string {
  // As render places it: a replaced layer's parent wins over parent_id.
  const nodeId = args.replace_id ?? args.parent_id
  const page =
    typeof nodeId === 'string'
      ? graphOf(figma).closest(nodeId, (node) => node.type === 'CANVAS')
      : undefined
  return page?.id ?? figma.currentPageId
}

/**
 * Runs an atomic tool, which records and commits its own step at once, from the layers it touched.
 * False when the call has to be recorded as other tools are, since it makes the first edit of a
 * slot that shows a component, which turns the component's copy into an instance.
 */
function runAtomicTool(
  { store, figma, def, args, signal, isLive }: EditorToolCall,
  options: AtomicToolOptions
): { result: unknown } | false {
  try {
    return { result: executeAtomicTool(store, figma, def, args, { ...options, signal, isLive }) }
  } catch (error) {
    if (error instanceof SlotClaimError) {
      return false
    }
    throw error
  }
}

/** Records a reply's call once it ran: its undo entry, its change, and where its agent worked. */
async function recordReplyCall(
  call: EditorToolCall,
  reply: ReplyCall,
  change: DocumentChange,
  undoBefore: ReturnType<EditorStore['undo']['peekUndo']>,
  viewPageId: string
): Promise<void> {
  const { store, figma, def } = call
  const { run, toolCallId } = reply
  if (!isEmptyDocumentChange(change)) run.changedCalls.add(toolCallId)
  recordRunUndoEntry(store, run, { tool: def.name, toolCallId }, undoBefore)
  // View tools (selection, viewport, pages) cannot change the document.
  if (toolChangesDocument(def)) {
    try {
      recordToolChange(store, toolCallId, change)
    } catch (error) {
      // The change record is a review aid; the edit and its undo entry already stand.
      console.warn('Could not record AI tool change', error)
    }
    // The agent shows where it edited, even on another page; layers the result names refine
    // this once the call returns.
    markRunChange(store, change)
  }
  // `switch_page` moves the run, and the user's view with it.
  if (figma.currentPageId !== viewPageId) await moveRunToPage(store, run, figma.currentPageId)
}

/**
 * Runs an edit while its document's lock is held, and records it. The lock is released once the
 * step and the reply's record of it are in, before the edit's fonts load.
 */
async function editAndRecord(
  call: EditorToolCall,
  reply: ReplyCall | null,
  release: () => void
): Promise<unknown> {
  const { store, figma, def, args } = call
  const viewPageId = figma.currentPageId
  const pageId = writtenPageId(figma, args)
  // A reply's first edit to a page keeps the whole page, which `changeBaseline` diffs.
  if (reply && toolChangesDocument(def) && !reply.run.baselines.has(pageId)) {
    recordRunBaseline(reply.run, store.snapshotPage(pageId))
  }
  const prefix = reply ? AI_UNDO_PREFIX : (call.source ?? AUTOMATION_UNDO_LABEL)
  const undoBefore = store.undo.peekUndo()
  const recorded: { change?: DocumentChange } = {}
  const options = {
    label: `${prefix}: ${def.name}`,
    pageId,
    onRecorded: (change: DocumentChange) => {
      recorded.change = change
    }
  }
  let settled = false
  const settle = async () => {
    if (settled) return
    settled = true
    try {
      if (reply && recorded.change) {
        await recordReplyCall(call, reply, recorded.change, undoBefore, viewPageId)
      }
    } finally {
      release()
    }
  }
  try {
    const atomic =
      isAtomicTool(def) && runAtomicTool(call, { label: prefix, onRecorded: options.onRecorded })
    if (atomic) {
      await settle()
      await loadAtomicToolFonts(store, figma, args, { isLive: call.isLive })
      return atomic.result
    }
    // A tool that answers with an error, as atomic tools' failures do, is rolled back too.
    const failure: { result?: unknown } = {}
    try {
      return await recordAgentEdit(
        store,
        isAtomicTool(def) ? { ...options, selection: 'keep' } : options,
        async () => {
          const result = isAtomicTool(def)
            ? executeSlotClaimingTool(figma, def, args)
            : await def.execute(figma, args)
          if (!isToolError(result)) return result
          failure.result = result
          throw new ToolAnsweredError()
        },
        { isLive: call.isLive, signal: call.signal, afterStep: settle }
      )
    } catch (error) {
      if (error instanceof ToolAnsweredError) return failure.result
      throw error
    }
  } finally {
    await settle()
  }
}

/**
 * Runs one call of an OpenPencil tool. An edit runs alone in its document, is recorded as one
 * undo entry, and, for a call that belongs to a chat reply, joins the reply's run so the reply
 * can revert it and the transcript shows what it changed.
 */
export async function runEditorTool(call: EditorToolCall): Promise<unknown> {
  const { store, figma, def, args } = call
  if (!def.mutates) return def.execute(figma, args)
  // Fonts load before the edit takes its turn, so an edit never waits on the network.
  try {
    await def.loadFonts(figma, args)
  } catch (error) {
    return toolFailure(error)
  }
  const reply = call.reply ?? null
  // Cancelled while waiting for its turn, as a WebMCP or MCP call can be: nothing is edited.
  const release = await acquireDocumentEdit(store, call.signal)
  // Whatever fails from here, the lock and the reply's count of running tools are released.
  let began = false
  let working: string | undefined
  try {
    call.signal?.throwIfAborted()
    // The call's API edits the document it was made for; one replaced while it waited its turn,
    // as the Code panel's preview does, is no longer the one anyone sees.
    if (graphOf(figma) !== store.graph) return { error: DOCUMENT_REPLACED }
    // Stopped while waiting for its turn: the reply is over, so nothing more is edited.
    if (reply && !reply.run.active) return { error: STOPPED_BEFORE_CALL }
    if (reply) {
      reply.run.beginTool()
      began = true
    }
    working = workingLayerId(call)
    if (working) store.aiMarkActive([working])
    return await editAndRecord(call, reply, release)
  } finally {
    release()
    if (began) reply?.run.endTool()
    if (working) store.aiClearActive([working])
  }
}
