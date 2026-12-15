import type { AutomationDocumentSummary } from '@open-pencil/core/tools'
import { isRecord, type UnknownRecord } from '@open-pencil/std/records'

import type { EditorStore } from '@/app/editor/active-store'
import {
  getTabById,
  getTabForStore,
  getTabsSnapshot,
  isTabIdFromAnotherPageLoad,
  type Tab
} from '@/app/tabs'

export type AutomationTargetArgs = {
  document_id?: unknown
  page_id?: unknown
}

export type AutomationTarget = {
  store: EditorStore
  documentId: string
  documentName: string
  path?: string
  pageId: string
  pageName: string
}

export type AutomationTargetResult = Omit<AutomationTarget, 'store'>

export function stripAutomationTargetArgs(args: UnknownRecord): UnknownRecord {
  const { document_id: _documentId, page_id: _pageId, ...rest } = args
  return rest
}

export function targetToResult(target: AutomationTarget): AutomationTargetResult {
  return {
    documentId: target.documentId,
    documentName: target.documentName,
    ...(target.path ? { path: target.path } : {}),
    pageId: target.pageId,
    pageName: target.pageName
  }
}

export type TargetResponse = Record<string, unknown> & { target: AutomationTargetResult }

/** Loads the target's page if it was never shown, so a command can read and change it. */
export async function prepareAutomationTarget(
  target: AutomationTarget,
  signal?: AbortSignal
): Promise<void> {
  if (!(await target.store.preparePageNodes(target.pageId))) {
    throw new Error(`Page "${target.pageId}" was closed before it finished loading`)
  }
  signal?.throwIfAborted()
}

export function responseWithTarget(body: unknown, target: AutomationTarget): TargetResponse {
  const targetResult = targetToResult(target)
  if (isRecord(body)) {
    return { ...body, target: targetResult }
  }
  return { ok: true, result: body, target: targetResult }
}

/**
 * `tab` when it holds a document. Home and a New tab carry an empty editor the window never
 * shows as a design, so automation neither lists nor edits them.
 */
function documentTab(tab: Tab | undefined): Tab | undefined {
  return tab?.kind === 'document' ? tab : undefined
}

function documentTabs(): Tab[] {
  return getTabsSnapshot().filter((tab) => tab.kind === 'document')
}

const NON_DOCUMENT_TAB_NAMES: Partial<Record<Tab['kind'], string>> = {
  home: 'Home',
  'new-file': 'a New tab'
}

/** Why a call that names no document has none to work on, and what to call instead. */
function selectedTabNotDocumentError(selected: Tab | undefined): Error {
  const shown = selected && NON_DOCUMENT_TAB_NAMES[selected.kind]
  const reason = shown ? `The selected tab is ${shown}, not a document` : 'No document is open'
  const open = documentTabs().map((tab) => `${tab.id} ("${tab.store.state.documentName}")`)
  const next =
    open.length > 0
      ? `Pass document_id to work on an open document: ${open.join(', ')}.`
      : 'Create one with create_document, or open one.'
  return new Error(`${reason}. ${next}`)
}

function requestedDocumentNotFoundError(documentId: string): Error {
  if (isTabIdFromAnotherPageLoad(documentId)) {
    return new Error(
      `Document "${documentId}" is not open in this app window: it is from another window or tab, or from before the app reloaded. Call list_documents for the documents open here.`
    )
  }
  return new Error(`Document "${documentId}" not found`)
}

/**
 * The open documents, with the tab in front marked `active` and, for an app chat's agent, its
 * chat's document marked `chat`: the one it works on whichever tab the person brings to the front.
 */
export function listAutomationDocuments(
  activeStore: EditorStore,
  chatStore?: EditorStore
): AutomationDocumentSummary[] {
  const activeTab = getTabForStore(activeStore)
  return documentTabs().map((tab) => {
    const pages = tab.store.graph.getPages().map((page) => ({ id: page.id, name: page.name }))
    const currentPage = tab.store.graph.getNode(tab.store.state.currentPageId)
    const summary: AutomationDocumentSummary = {
      id: tab.id,
      name: tab.store.state.documentName,
      kind: tab.store.state.documentKind,
      active: tab.id === activeTab?.id,
      current_page_id: tab.store.state.currentPageId,
      current_page_name: currentPage?.name ?? '',
      pages
    }
    const path = tab.store.getDocumentFilePath()
    if (path) summary.path = path
    if (chatStore) summary.chat = tab.store === chatStore
    return summary
  })
}

function readString(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined
}

export function resolveAutomationTarget(
  activeStore: EditorStore,
  args: AutomationTargetArgs | undefined
): AutomationTarget {
  const requestedDocumentId = readString(args?.document_id)
  const selected = getTabForStore(activeStore)
  const tab = documentTab(requestedDocumentId ? getTabById(requestedDocumentId) : selected)
  if (!tab) {
    throw requestedDocumentId
      ? requestedDocumentNotFoundError(requestedDocumentId)
      : selectedTabNotDocumentError(selected)
  }

  const requestedPageId = readString(args?.page_id)
  const pageId = requestedPageId ?? tab.store.state.currentPageId
  const page = tab.store.graph.getNode(pageId)
  if (page?.type !== 'CANVAS') {
    throw new Error(`Page "${pageId}" not found in document "${tab.id}"`)
  }

  const path = tab.store.getDocumentFilePath()
  return {
    store: tab.store,
    documentId: tab.id,
    documentName: tab.store.state.documentName,
    ...(path ? { path } : {}),
    pageId,
    pageName: page.name
  }
}

/**
 * The document each agent session last worked on, by session id, with its name for when it
 * closes. A call that names no document stays there, rather than following whichever tab the
 * person or another agent brings to the front. An app chat's agent has its chat's document
 * instead.
 */
type SessionDocument = Pick<AutomationTargetResult, 'documentId' | 'documentName'>
// null means a replacement whose original target is no longer known.
const sessionDocuments = new Map<string, SessionDocument | null>()

/** `args` with the document the session `session` last worked on, when they name none. */
export function withSessionDocument(
  session: string | undefined,
  args: UnknownRecord
): UnknownRecord {
  if (session === undefined || readString(args.document_id)) return args
  const remembered = sessionDocuments.get(session)
  if (remembered === null)
    throw new Error('The previous session lost its document. Pass document_id from list_documents.')
  if (!remembered) return args
  if (!documentTab(getTabById(remembered.documentId))) {
    throw new Error(
      `The document this session worked on, "${remembered.documentName}", is closed. ` +
        'Pass document_id from list_documents to work on an open document.'
    )
  }
  return { ...args, document_id: remembered.documentId }
}

/** Remembers that the session `session` worked on `target`'s document. */
export function rememberSessionDocument(
  session: string | undefined,
  target: SessionDocument
): void {
  if (session === undefined) return
  sessionDocuments.set(session, {
    documentId: target.documentId,
    documentName: target.documentName
  })
}

/**
 * Ends the document of session `session`. With `evicted`, the server ended the session to make
 * room or after it sat idle and its client opens another by itself, so the document is set aside for that one.
 */
export function forgetSessionDocument(session: string, evicted = false, resumes?: string): void {
  // An unclaimed replacement may have lost its initialize reply. Keep the original retryable.
  const document = sessionDocuments.has(session)
    ? sessionDocuments.get(session)
    : resumes && parkedDocuments.get(resumes)
  sessionDocuments.delete(session)
  if (!evicted) parkedDocuments.delete(session)
  if (!evicted || !document) return
  parkedDocuments.set(session, document)
  const oldest = parkedDocuments.keys().next()
  if (parkedDocuments.size > PARKED_DOCUMENTS_MAX && !oldest.done) {
    parkedDocuments.delete(oldest.value)
  }
}

/** How many documents of sessions the server ended to make room are kept for their clients. */
const PARKED_DOCUMENTS_MAX = 32

const parkedDocuments = new Map<string, SessionDocument>()

/** Claim once, without overwriting an explicit target chosen on a later call. */
export function resumeSessionDocument({
  session,
  resumes
}: {
  session: string
  resumes?: string
}): void {
  if (!resumes || sessionDocuments.has(session)) return
  // A session the server ended without telling the app, as when the server itself stopped, still
  // has its binding where the app left it.
  const retained = sessionDocuments.get(resumes)
  if (retained) sessionDocuments.delete(resumes)
  const document = parkedDocuments.get(resumes) ?? retained
  sessionDocuments.set(session, document ?? null)
  // All unclaimed replacements share one binding. Claiming any of them consumes it once.
  if (document) {
    for (const [id, binding] of parkedDocuments)
      if (binding === document) parkedDocuments.delete(id)
  }
}
