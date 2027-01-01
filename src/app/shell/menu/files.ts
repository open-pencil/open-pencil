import { open } from '@tauri-apps/plugin-dialog'
import { readFile } from '@tauri-apps/plugin-fs'
import { useFileDialog } from '@vueuse/core'
import { uniq } from 'es-toolkit/array'
import { basename } from 'pathe'
import { decode } from 'ufo'

import { BUILTIN_IO_FORMATS, IORegistry } from '@open-pencil/core/io'
import { MAX_REMOTE_FILE_BYTES, readBoundedBody } from '@open-pencil/core/io/remote'
import { errorMessage, isAbortError } from '@open-pencil/std/errors'
import { anySignal, untilAborted } from '@open-pencil/std/timing'
import { messageStores } from '@open-pencil/vue/i18n'

import { setOpenPencilOpenFileHandler } from '@/app/browser-bridge'
import { resolveBrowserFileURL } from '@/app/document/io/browser'
import { isFigArchiveName } from '@/app/document/io/names'
import { readFileModified } from '@/app/document/io/source/modified'
import type { EditorStore } from '@/app/editor/active-store'
import { notificationMessages } from '@/app/i18n/notifications'
import { openFailureMessage } from '@/app/i18n/notifications/open-failure'
import { rememberRecentFile } from '@/app/recent-files'
import { toast } from '@/app/shell/ui'
import { getTabsSnapshot, openFileInNewTab, switchTab } from '@/app/tabs'
import type { DesignFile } from '@/app/tabs/open/file'
import { findTabByFileIdentity } from '@/app/tabs/open/identity'
import { isTauri } from '@/app/tauri/env'
import { IS_BROWSER } from '@/constants'

const io = new IORegistry(BUILTIN_IO_FORMATS)
/** HTML pages, which open as documents or are placed as layers. */
export const DOM_DOCUMENT_EXTENSIONS = ['html', 'htm', 'xhtml'] as const
const READABLE_DOCUMENT_EXTENSIONS = uniq([
  ...io.listReadableFormats().flatMap((format) => format.extensions),
  ...DOM_DOCUMENT_EXTENSIONS
])
const DESIGN_FILE_SUFFIXES = READABLE_DOCUMENT_EXTENSIONS.map(
  (extension): `.${string}` => `.${extension}`
)
const DESIGN_FILE_ACCEPT = DESIGN_FILE_SUFFIXES.join(',')

const fileDialog = useFileDialog({
  accept: DESIGN_FILE_ACCEPT,
  multiple: true,
  reset: true
})

fileDialog.onChange((files) => {
  if (!files) return
  void openDesignFileBatch(
    files,
    (file) => file.name,
    (file) => openDesignFile(file)
  )
})

/**
 * Opens a picked or dropped document in a new tab, rejecting formats OpenPencil cannot read.
 * A file system handle, when the browser provides one, lets the tab save back to the file.
 */
export async function openDesignFile(file: File, handle?: FileSystemFileHandle): Promise<void> {
  assertSupportedDesignFile(file.name)
  await openFileInNewTab(file, { handle })
}

if (IS_BROWSER && 'window' in globalThis) {
  setOpenPencilOpenFileHandler(async (path: string) => {
    await openBrowserFileFromURL(resolveBrowserFileURL(path))
  })
}

/**
 * The file name a URL ends in, decoded, so `my%20design.fig` opens as "my design"; a malformed
 * escape stays as written.
 */
function fileNameFromURL(url: URL): string {
  return decode(basename(url.pathname)) || 'file.fig'
}

/** Fetches a document over HTTP and opens it in a new tab. Browser builds only. */
/** Opens the design file at `url` in a new tab, and resolves with that tab's store. */
export async function openBrowserFileFromURL(url: URL, init?: RequestInit): Promise<EditorStore> {
  // The cap needs a controller of its own, so a caller's signal is combined with it
  // rather than replaced: dropping it would leave the caller unable to cancel.
  const controller = new AbortController()
  const signal = anySignal([init?.signal, controller.signal])
  signal.throwIfAborted()
  const response = await fetch(url, { ...init, signal })
  if (!response.ok)
    throw new Error(`Failed to fetch file: ${response.status} ${response.statusText}`)
  const bytes = await readBoundedBody(response, MAX_REMOTE_FILE_BYTES, {
    onExceeded: () => controller.abort()
  })
  signal.throwIfAborted()
  if (bytes.byteLength === 0) {
    throw new Error('Failed to fetch file: the response carried no body')
  }
  const name = fileNameFromURL(url)
  assertSupportedDesignFile(name)
  const file = new File([bytes], name, { type: 'application/octet-stream' })
  return openFileInNewTab(file, { path: url.href, signal: init?.signal ?? undefined })
}

function isSupportedDesignFile(fileName: string): boolean {
  return io.findReader(fileName) !== null || isDOMDocumentFile(fileName)
}

/** Whether a file is an HTML page by its name, which opens or is placed as layers. */
/** Markdown, which the canvas places as a spec and File → Open opens as one. */
export const MARKDOWN_EXTENSIONS = ['md', 'markdown'] as const

export function isMarkdownFile(fileName: string): boolean {
  const lowerName = fileName.toLowerCase()
  return MARKDOWN_EXTENSIONS.some((extension) => lowerName.endsWith(`.${extension}`))
}

export function isDOMDocumentFile(fileName: string): boolean {
  const lowerName = fileName.toLowerCase()
  return DOM_DOCUMENT_EXTENSIONS.some((extension) => lowerName.endsWith(`.${extension}`))
}

function assertSupportedDesignFile(fileName: string): void {
  if (!isSupportedDesignFile(fileName)) {
    throw new Error(`Unsupported document format: ${fileName}`)
  }
}

export async function openDesignFileBatch<T>(
  items: Iterable<T>,
  displayName: (item: T) => string,
  openItem: (item: T) => Promise<unknown>
): Promise<void> {
  for (const item of items) {
    try {
      await openItem(item)
    } catch (error) {
      const name = displayName(item)
      const detail = openFailureMessage(error)
      console.error(`Failed to open ${name}:`, error)
      toast.error(notificationMessages.get().openFileFailed({ name, error: detail }))
    }
  }
}

/** A design file read on desktop, and when it last changed, a time never newer than its bytes. */
export interface TauriDesignFile {
  file: DesignFile
  modified: number | null
}

export async function readTauriDesignFile(path: string): Promise<TauriDesignFile> {
  assertSupportedDesignFile(path)
  // Read before the bytes: a write in between leaves an older time, which a save checks against.
  const modified = await readFileModified({ path })
  const bytes = await readFile(path)
  const name = basename(path) || 'file.fig'
  const file = isFigArchiveName(name) ? { name, figBytes: bytes } : new File([bytes], name)
  return { file, modified }
}

export async function chooseTauriOpenPaths(): Promise<string[]> {
  const paths = await open({
    filters: [
      { name: messageStores.files.get().designFileType, extensions: READABLE_DOCUMENT_EXTENSIONS }
    ],
    multiple: true
  })
  if (!paths) return []
  return typeof paths === 'string' ? [paths] : paths
}

/** What the fs plugin answers for a file the editor was not given. */
function isForbiddenPath(error: unknown): boolean {
  return errorMessage(error).startsWith('forbidden path')
}

/**
 * The file at `path`, or the one the person picks there when the editor was not given it, as a
 * recent file from before the editor reached only the files it was given. The Open dialog
 * starts at the file, so one click gives it back. Null when the person cancels.
 */
async function readOrPickDesignFile(
  path: string
): Promise<(TauriDesignFile & { path: string }) | null> {
  try {
    return { ...(await readTauriDesignFile(path)), path }
  } catch (error) {
    if (!isForbiddenPath(error)) throw error
  }
  const picked = await open({
    defaultPath: path,
    filters: [
      { name: messageStores.files.get().designFileType, extensions: READABLE_DOCUMENT_EXTENSIONS }
    ]
  })
  if (typeof picked !== 'string') return null
  return { ...(await readTauriDesignFile(picked)), path: picked }
}

/**
 * Opens the design file at `path` on desktop, and resolves with its tab's store. One the person
 * asked for, as from Open Recent, is picked again in the Open dialog when the editor was not given
 * it; an agent's file was given when the person allowed the agent to open it.
 */
export async function openFileFromPath(
  path: string,
  { askAgain = false, signal }: { askAgain?: boolean; signal?: AbortSignal } = {}
): Promise<EditorStore | undefined> {
  if (!isTauri()) return undefined
  signal?.throwIfAborted()
  const reading = askAgain
    ? readOrPickDesignFile(path)
    : readTauriDesignFile(path).then((read) => ({ ...read, path }))
  const read = await (signal ? untilAborted(reading, signal) : reading)
  signal?.throwIfAborted()
  if (!read) return undefined
  const store = await openFileInNewTab(read.file, {
    path: read.path,
    modified: read.modified,
    signal
  })
  rememberRecentFile(read.path, store.state.documentKind)
  return store
}

/**
 * Focuses the tab already showing `path` without touching the disk. False when no tab
 * holds it, which lets a caller fall back to opening the file. `openFileFromPath` would
 * also land on the existing tab, but only after re-reading the file, so a document that
 * moved or lost its permissions since it opened would reject instead of being focused.
 */
export async function activateTabForPath(path: string): Promise<boolean> {
  const tab = await findTabByFileIdentity(getTabsSnapshot(), { handle: null, path })
  if (!tab) return false
  // The tab can close while the identity lookup awaits, and `switchTab` then does nothing:
  // reporting success here would make the caller skip opening the file.
  return switchTab(tab.id)
}

export async function openFileDialog() {
  if (isTauri()) {
    const paths = await chooseTauriOpenPaths()
    await openDesignFileBatch(paths, (path) => basename(path) || path, openFileFromPath)
    return
  }

  if (window.showOpenFilePicker) {
    try {
      const handles = await window.showOpenFilePicker({
        multiple: true,
        types: [
          {
            description: messageStores.files.get().designFileType,
            // Every format the app opens, by extension, as the other pickers list them.
            accept: { 'application/octet-stream': DESIGN_FILE_SUFFIXES }
          }
        ]
      })
      await openDesignFileBatch(
        handles,
        (handle) => handle.name,
        async (handle) => {
          const file = await handle.getFile()
          assertSupportedDesignFile(file.name)
          await openFileInNewTab(file, { handle })
        }
      )
      return
    } catch (e) {
      if (isAbortError(e)) return
    }
  }

  fileDialog.open()
}
