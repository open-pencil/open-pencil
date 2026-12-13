import * as v from 'valibot'

import { DOCUMENT_EXTENSIONS, documentKindOfFile } from '@open-pencil/core/io'
import { parseToolArgs } from '@open-pencil/core/tools'
import { DOCUMENT_KINDS, type DocumentKind } from '@open-pencil/scene-graph'

import {
  resolveAutomationTarget,
  responseWithTarget,
  type AutomationTarget,
  type TargetResponse
} from '@/app/automation/bridge/target'
import { resolveBrowserFileURL } from '@/app/document/io/browser'
import { documentPathFor } from '@/app/document/io/names'
import type { EditorStore } from '@/app/editor/active-store'
import { openBrowserFileFromURL } from '@/app/shell/menu/files'
import { openFileFromPath } from '@/app/shell/menu/use'
import { closeTab, createDocumentTabWith, getTabById } from '@/app/tabs'
import { isTauri } from '@/app/tauri/env'

/** Where a browser app reads and writes the paths the file tools name: the MCP server's `/files/`. */
export interface AutomationFiles {
  url: (path: string) => URL
  headers: Record<string, string>
}

const saveArgsSchema = v.object({ path: v.optional(v.string()) })
const createArgsSchema = v.object({
  path: v.optional(v.string()),
  kind: v.optional(v.picklist(DOCUMENT_KINDS)),
  name: v.optional(v.pipe(v.string(), v.trim(), v.minLength(1)))
})

/**
 * Automation always writes a Figma archive. The destination is the path asked for, or else the
 * file `saveFigFile` will write: a desktop path, or the browser handle `createWritable` will
 * open. That handle is installed by Save As before the write, and the remembered identity is
 * updated only after success, so the two can differ. A stored document has no such file.
 * `open_document` reads `.fig` and `.jam` as that archive and any other extension, such as `.pen`,
 * as another format, so a mismatched destination is refused before a byte is written, and the
 * error names the path to retry with.
 */
function inPlaceSaveName(store: AutomationTarget['store']): string | null {
  if (store.getStorageBinding()) return null
  const filePath = store.getDocumentFilePath()
  if (filePath && isTauri()) return filePath
  return store.getDocumentFileHandle()?.name ?? null
}

function hasDocumentExtension(path: string, kind: DocumentKind): boolean {
  return path.toLowerCase().endsWith(`.${DOCUMENT_EXTENSIONS[kind]}`)
}

function assertAutomationSaveDestination(
  store: AutomationTarget['store'],
  path: string | undefined
): void {
  const kind = store.state.documentKind
  const extension = DOCUMENT_EXTENSIONS[kind]
  if (path) {
    if (hasDocumentExtension(path, kind)) return
    throw new Error(
      `Cannot save to "${path}": only .${extension} files can be saved. ` +
        `Save to "${documentPathFor(path, kind)}" instead.`
    )
  }
  const current = inPlaceSaveName(store)
  if (!current || hasDocumentExtension(current, kind)) return
  throw new Error(
    `"${store.state.documentName}" is open from "${current}", which cannot be saved: ` +
      `only .${extension} files can be. Save to "${documentPathFor(current, kind)}" instead.`
  )
}

const KIND_NAMES = {
  design: 'a design',
  board: 'a board',
  slides: 'a slide deck'
} as const satisfies Record<DocumentKind, string>

/**
 * The kind of document `create_document` makes: the one asked for, or else the one its path saves
 * as, so `retro.jam` makes a board. A path that saves as another kind is refused before the tab
 * opens, with the path to retry with.
 */
function newDocumentKind(path: string | undefined, kind: DocumentKind | undefined): DocumentKind {
  const pathKind = path ? documentKindOfFile(path) : undefined
  if (!path || !kind || pathKind === kind) return kind ?? pathKind ?? 'design'
  throw new Error(
    `Cannot create ${KIND_NAMES[kind]} at "${path}": it saves as .${DOCUMENT_EXTENSIONS[kind]}. ` +
      `Create it at "${documentPathFor(path, kind)}" instead.`
  )
}

/** Without a file to save to, point at a `.fig` beside the file the document came from. */
function unsavedDocumentError(store: AutomationTarget['store']): Error {
  const kind = store.state.documentKind
  const name = store.state.documentName
  const source = store.getSourceIdentity().path
  if (!source) {
    return new Error(
      `"${name}" has not been saved to a file yet; ` +
        `save it to a path ending in .${DOCUMENT_EXTENSIONS[kind]}`
    )
  }
  return new Error(
    `"${name}" was opened from "${source}", which cannot be saved. ` +
      `Save to "${documentPathFor(source, kind)}" instead.`
  )
}

const closeArgsSchema = v.object({
  path: v.optional(v.string()),
  unsaved: v.optional(v.picklist(['error', 'save', 'discard']), 'error')
})

/**
 * The file commands. `files` is the MCP server a browser app reads and writes paths through;
 * without one, as in-process on the landing page, a browser path is a URL beside the page.
 */
export function createFileHandlers(files?: AutomationFiles) {
  /**
   * A browser cannot write the path, so the MCP server writes a copy there, and the document
   * counts as saved as after a download.
   */
  async function writeThroughServer(
    server: AutomationFiles,
    path: string,
    data: Uint8Array
  ): Promise<void> {
    const response = await fetch(server.url(path), {
      method: 'PUT',
      headers: { ...server.headers, 'content-type': 'application/octet-stream' },
      body: new Uint8Array(data)
    })
    if (!response.ok) throw new Error(`Could not write ${path}: ${await response.text()}`)
  }

  // Automation never opens the Save dialog: nobody may be there to answer it.
  async function saveWithoutPrompt(store: AutomationTarget['store'], path?: string): Promise<void> {
    const name = store.state.documentName
    // close_document with unsaved "save" uses this too, so an existing file is checked the same way.
    assertAutomationSaveDestination(store, path || undefined)
    if (!path && !store.hasWritableSource()) throw unsavedDocumentError(store)
    if (path && files && !isTauri()) {
      await store.saveFigFileCopy((data) => writeThroughServer(files, path, data))
      return
    }
    // On desktop the app made the file's folder when the person allowed the save.
    // A failed save to a new path leaves the document with the source it had.
    const saved = path ? await store.saveFigFileToPath(path) : await store.saveFigFile()
    if (!saved) throw new Error(`Could not save "${name}"`)
  }

  async function handleSaveFile(target: AutomationTarget, args: unknown): Promise<unknown> {
    const { path } = parseToolArgs('save_document', saveArgsSchema, args)
    await saveWithoutPrompt(target.store, path)
    return { ok: true, result: { saved: true } }
  }

  async function handleCloseFile(target: AutomationTarget, args: unknown): Promise<unknown> {
    const { path, unsaved } = parseToolArgs('close_document', closeArgsSchema, args)
    const store = target.store
    if (store.hasUnsavedChanges()) {
      if (unsaved === 'error') {
        throw new Error(
          `"${store.state.documentName}" has unsaved changes. ` +
            'Save or discard them: CLI --save or --discard, MCP unsaved "save" or "discard"'
        )
      }
      if (unsaved === 'save') await saveWithoutPrompt(store, path)
    }
    await closeTab(target.documentId, unsaved === 'discard' ? 'discard' : 'save')
    return { ok: true, result: { closed: getTabById(target.documentId) === undefined } }
  }

  // Creating and opening work while the selected tab is Home or a New tab.
  async function handleNewDocument(args: unknown): Promise<TargetResponse> {
    const { path, kind, name } = parseToolArgs('create_document', createArgsSchema, args)
    const tab = await createDocumentTabWith(newDocumentKind(path, kind), async ({ store }) => {
      // A saved document is named after its file.
      if (path) await saveWithoutPrompt(store, path)
      else if (name) store.renameDocument(name)
    })
    const target = resolveAutomationTarget(tab.store, { document_id: tab.id })
    return responseWithTarget({ ok: true, result: { created: true } }, target)
  }

  async function handleOpenFile(args: unknown, signal?: AbortSignal): Promise<TargetResponse> {
    const path = (args as { path?: string }).path
    if (!path) throw new Error('Missing "path" in args')
    // The opened tab's own store, not the active one: another tab can come to the front while
    // the file is read and decoded.
    let store: EditorStore | undefined
    if (isTauri()) {
      store = await openFileFromPath(path, { signal })
    } else if (files) {
      // The browser cannot read the path, so it fetches it from the MCP server, with the same
      // cap and format check as every other browser open.
      store = await openBrowserFileFromURL(files.url(path), { headers: files.headers, signal })
    } else {
      store = await openBrowserFileFromURL(resolveBrowserFileURL(path), { signal })
    }
    if (!store) throw new Error(`Could not open "${path}"`)
    const target = resolveAutomationTarget(store, undefined)
    return responseWithTarget({ ok: true, result: { opened: true } }, target)
  }

  return { handleSaveFile, handleCloseFile, handleNewDocument, handleOpenFile }
}
