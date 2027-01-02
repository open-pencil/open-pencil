import { filename } from 'pathe/utils'

import { BUILTIN_IO_FORMATS, IORegistry } from '@open-pencil/core/io'
import type { DesignViewport } from '@open-pencil/dom-css'
import type { SceneGraph } from '@open-pencil/scene-graph'
import { untilAborted } from '@open-pencil/std/timing'
import { nextFrame } from '@open-pencil/vue/shared/frame'

import { documentAssetReader } from '@/app/document/io/assets'
import { readFigDocument } from '@/app/document/io/fig'
import { isFigArchiveName } from '@/app/document/io/names'
import type { DocumentSourceIdentity } from '@/app/document/io/types'
import { appIcons } from '@/app/editor/icons/provider'
import type { EditorPreparationHandle } from '@/app/editor/preparation/types'
import type { EditorStore } from '@/app/editor/session'
import {
  createFileOpenCoordinator,
  createPendingFileOpen,
  waitForFileOpenCleanup
} from '@/app/tabs/open/coordinator'
import { refreshOpenedFigCover, watchOpenedFigCover } from '@/app/tabs/open/cover'
import { findTabByFileIdentity } from '@/app/tabs/open/identity'
import {
  failPreparation,
  releaseOpeningTab,
  reusableTabStore,
  showImportedGraph
} from '@/app/tabs/open/show'
import { getTabForStore, getTabsSnapshot, switchTab } from '@/app/tabs/state'

const io = new IORegistry(BUILTIN_IO_FORMATS)
const fileOpenCoordinator = createFileOpenCoordinator()

class EditedOpeningTabError extends Error {
  constructor() {
    super('The opening tab was edited while the file was loading')
    this.name = 'EditedOpeningTabError'
  }
}

/**
 * A file the browser granted, or one whose bytes are already read. Those are never wrapped in a
 * File to be read back: WebKit fails to read one over 100 MiB on macOS 27.3.
 */
export type DesignFile = File | { name: string; bytes: Uint8Array }

function isDOMImportFile(file: DesignFile): boolean {
  return /\.(html?|xhtml)$/i.test(file.name)
}

/** A page fetched from the web: the address it came from and what its document is called. */
export interface OpenedWebPage {
  url: string
  title: string
  /** The window the page is laid out in; a desktop browser's when not given. */
  viewport?: DesignViewport
  /** Renders the page in the desktop app first, so its scripts build it. */
  render?: boolean
  /** The page has no HTML but what rendering it gives, as when its site let only a browser in. */
  rendersOnly?: boolean
}

export interface OpenInTabOptions {
  /** The file the browser granted, which saving writes back to. */
  handle?: FileSystemFileHandle
  /** Where the file lives: a desktop path, or the address a browser document came from. */
  path?: string
  /**
   * Opens the file as this web page: as HTML, whatever its name, its stylesheets and pictures
   * read from where it lives, and its document called by the page's title.
   */
  webPage?: OpenedWebPage
  /**
   * When the file at `path` last changed, read no later than its bytes, so the time is never newer
   * than what the document holds. A file from `handle` carries its own.
   */
  modified?: number | null
  /** Cancels this caller's wait, and the open itself when no other caller is waiting. */
  signal?: AbortSignal
}

/**
 * Opens a file in a tab, or shows the tab that already has it or is opening it. An HTML file or
 * a web page is imported as a DOM document; any other is read as the format its name says.
 */
export async function openFileInNewTab(
  file: DesignFile,
  options: OpenInTabOptions = {}
): Promise<EditorStore> {
  const { handle, path, signal, webPage } = options
  signal?.throwIfAborted()
  const identity: DocumentSourceIdentity = {
    handle: handle ?? null,
    path: path ?? null
  }
  const kind = webPage || isDOMImportFile(file) ? 'dom-import' : 'document-open'
  for (;;) {
    const decision = await decideFileOpen(file, identity, kind, options)
    if (decision.kind === 'existing') return decision.store
    if (decision.kind === 'closing') {
      // Cleanup only holds retries for this file, leaving other open decisions free to run.
      await waitForFileOpenCleanup(decision.completion, signal)
      continue
    }
    const waiting = decision.waitForOpen()
    if (decision.kind === 'owner') {
      void finishFileOpen(file, kind, options, decision).catch((error) => {
        decision.pendingOpen.reject(error)
      })
    }
    return waiting
  }
}

function decideFileOpen(
  file: DesignFile,
  identity: DocumentSourceIdentity,
  kind: 'dom-import' | 'document-open',
  { path, signal, webPage }: OpenInTabOptions
) {
  return fileOpenCoordinator.decide(async () => {
    signal?.throwIfAborted()
    const pending = await fileOpenCoordinator.findPending(identity)
    signal?.throwIfAborted()
    if (pending?.cancelledByCallers) {
      return { kind: 'closing' as const, completion: pending.completion }
    }
    if (pending) {
      const tab = getTabForStore(pending.store)
      if (tab && switchTab(tab.id)) {
        return { kind: 'pending' as const, waitForOpen: pending.join(signal) }
      }
      // The closed tab's read may still be ending; do not join its load.
      fileOpenCoordinator.remove(pending)
    }

    const existing = await findTabByFileIdentity(getTabsSnapshot(), identity)
    signal?.throwIfAborted()
    if (existing && switchTab(existing.id)) {
      if (path && isFigArchiveName(path)) {
        watchOpenedFigCover(path, existing.store)
        void refreshOpenedFigCover(path, existing.store)
      }
      return { kind: 'existing' as const, store: existing.store }
    }

    const opening = reusableTabStore()
    const { store } = opening
    const reused = opening.created
      ? null
      : { graph: store.graph, name: store.state.documentName, showUI: store.state.showUI }
    const openingName = webPage?.title ?? filename(file.name) ?? file.name
    store.state.documentName = openingName
    const load = store.preparationController.begin({ kind, subject: file.name })

    const pendingOpen = createPendingFileOpen(identity, store, load)
    fileOpenCoordinator.add(pendingOpen)
    return {
      kind: 'owner' as const,
      pendingOpen,
      opening,
      load,
      reused,
      openingName,
      waitForOpen: pendingOpen.join(signal)
    }
  })
}

type OwnedFileOpen = Extract<Awaited<ReturnType<typeof decideFileOpen>>, { kind: 'owner' }>

async function finishFileOpen(
  file: DesignFile,
  kind: 'dom-import' | 'document-open',
  { handle, path, webPage, modified }: OpenInTabOptions,
  { pendingOpen, opening, load, reused, openingName }: OwnedFileOpen
) {
  const { store } = pendingOpen
  let writtenName = openingName
  const setName = (name: string) => {
    if (store.state.documentName !== writtenName) return
    store.state.documentName = name
    writtenName = name
  }
  const beforeReplace = () => {
    if (store.hasUnsavedDocumentEdits()) throw new EditedOpeningTabError()
  }
  try {
    load.signal.throwIfAborted()
    if (kind === 'dom-import') {
      const page = file instanceof File ? file : new File([Uint8Array.from(file.bytes)], file.name)
      await store.openDOMFile(page, {
        handle,
        path,
        webPage,
        preparation: load,
        beforeReplace,
        setName
      })
    } else {
      const time = modified ?? (handle && 'lastModified' in file ? file.lastModified : null)
      await showFileGraph(store, file, { handle, path, modified: time }, load, beforeReplace)
    }
    if (pendingOpen.cancelledByCallers) load.signal.throwIfAborted()
    load.complete()
    pendingOpen.resolve()
  } catch (error) {
    failPreparation(load, 'decode-failed', error)
    try {
      const editedBeforeImport = error instanceof EditedOpeningTabError
      const callerCancelled = pendingOpen.cancelledByCallers
      // Whatever stopped the open, a tab someone edited meanwhile stays with those edits.
      const hasEdits = store.hasUnsavedDocumentEdits()
      if ((callerCancelled || editedBeforeImport) && reused && !store.state.preparation) {
        // HTML can be visible before the import sets its source. Restore the empty tab when its
        // imported layers are the only change and no different preparation took over.
        const { handle: sourceHandle, path: sourcePath } = store.getSourceIdentity()
        if (reused.graph !== store.graph && !hasEdits && !sourceHandle && !sourcePath) {
          const interrupted = store.graph
          store.replaceGraph(reused.graph)
          store.releaseGraphResources(interrupted)
          store.markDocumentSaved()
          store.state.showUI = reused.showUI
        }
        if (reused.graph === store.graph) setName(reused.name)
      }
      if (!hasEdits && !editedBeforeImport) await releaseOpeningTab(opening)
    } finally {
      pendingOpen.reject(error)
    }
  } finally {
    fileOpenCoordinator.remove(pendingOpen)
  }
}

async function showFileGraph(
  store: EditorStore,
  file: DesignFile,
  {
    handle,
    path,
    modified
  }: { handle?: FileSystemFileHandle; path?: string; modified: number | null },
  load: EditorPreparationHandle,
  beforeReplace: () => void
) {
  await untilAborted(nextFrame(), load.signal)
  load.update({ phase: 'reading', detail: file.name })
  const isFig = isFigArchiveName(file.name)
  let imported: SceneGraph
  let sourceFormat: string
  if (isFig) {
    load.update({ phase: 'decoding', detail: file.name })
    imported = await readFigDocument(file instanceof File ? file : file.bytes, load.signal)
    sourceFormat = 'fig'
  } else {
    const data =
      file instanceof File
        ? new Uint8Array(await untilAborted(file.arrayBuffer(), load.signal))
        : file.bytes
    const reading = io.readDocument(
      {
        name: file.name,
        mimeType: file instanceof File ? file.type || undefined : undefined,
        data,
        readAsset: documentAssetReader(path)
      },
      { icons: appIcons }
    )
    const result = await untilAborted(reading, load.signal)
    imported = result.graph
    sourceFormat = result.sourceFormat
  }

  await showImportedGraph(
    store,
    imported,
    () => {
      store.setDocumentSource(file.name, sourceFormat, handle, path, modified)
      if (isFig && path) watchOpenedFigCover(path, store)
    },
    load,
    beforeReplace
  )
  if (isFig && path) void refreshOpenedFigCover(path, store)
}
