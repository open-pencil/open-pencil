import { open } from '@tauri-apps/plugin-dialog'
import { StorageSerializers, useLocalStorage } from '@vueuse/core'
import { isEqual } from 'es-toolkit'
import { basename } from 'pathe'
import * as v from 'valibot'

import { librarySummarySchema, type LibrarySummary } from '@open-pencil/core/library'
import type { LibraryLocation, SceneGraph } from '@open-pencil/scene-graph'
import { isAbortError } from '@open-pencil/std/errors'
import { messageStores } from '@open-pencil/vue/i18n'

import type { EditorStore } from '@/app/editor/session'
import { changeLibraryBindings } from '@/app/libraries/bindings'
import {
  browserLibraryFile,
  desktopLibraryFile,
  LibraryDocumentCatalog,
  LibraryDocumentCatalogs,
  LibraryFileMissingError
} from '@/app/libraries/catalog/library-document'
import { libraryKey } from '@/app/libraries/keys'
import { handlesMatch } from '@/app/tabs/open/identity'
import { isTauri } from '@/app/tauri/env'
import { IS_BROWSER } from '@/constants'

import { keepLibraryFile, keptLibraryFile, keptLibraryFiles } from './handles'
import { libraryFileReference, rebaseLibraryFile, resolveLibraryFile } from './paths'

export type FileLocation = Extract<LibraryLocation, { kind: 'file' }>

const MAX_KNOWN_FILES = 50

/**
 * Library files the desktop app has opened or published, newest first, so Browse libraries can
 * offer them. Only a list to pick from: a document finds its libraries by the paths it keeps.
 */
const knownFilesSchema = v.array(v.object({ path: v.string(), summary: librarySummarySchema }))

type KnownLibraryFile = v.InferOutput<typeof knownFilesSchema>[number]

const stored = useLocalStorage<unknown>('open-pencil:library-files', [], {
  serializer: StorageSerializers.object,
  writeDefaults: false
})

function knownLibraryFiles(): KnownLibraryFile[] {
  const parsed = v.safeParse(knownFilesSchema, stored.value)
  return parsed.success ? parsed.output : []
}

/** Remembers the desktop library file at `path`, by its absolute path, as publishing `summary`. */
export function rememberLibraryFile(path: string, summary: LibrarySummary): void {
  const others = knownLibraryFiles().filter((file) => file.path !== path)
  stored.value = [{ path, summary }, ...others].slice(0, MAX_KNOWN_FILES)
}

/** Whether the browser can be given files to read again, as Chromium can. */
function browserKeepsFiles(): boolean {
  return IS_BROWSER && !isTauri() && !!window.showOpenFilePicker
}

/**
 * Whether the document can use library files: one kept on this computer, on the desktop or in a
 * browser that can be given files. A document kept in a bucket or a workspace uses libraries kept
 * there, which others who open it reach too.
 */
export function usesLibraryFiles(editor: EditorStore): boolean {
  return !editor.getStorageBinding() && (isTauri() || browserKeepsFiles())
}

/**
 * The file `location` names for `editor`'s document, as this computer tells it from others: by its
 * absolute path on the desktop, where two documents name different files `kit.fig`; as named in a
 * browser, which keeps files by name.
 */
export function libraryFileIdentity(editor: EditorStore, location: FileLocation): FileLocation {
  return { kind: 'file', path: libraryFilePath(editor, location) ?? location.path }
}

/** `identity`, a file as `libraryFileIdentity` tells it, as `editor`'s document names it now. */
export function libraryFileFor(editor: EditorStore, identity: FileLocation): FileLocation {
  return isTauri() ? pickedFileLocation(editor, { path: identity.path }) : identity
}

/** The absolute path of the library file `location` names for `editor`'s desktop document. */
export function libraryFilePath(editor: EditorStore, location: FileLocation): string | null {
  return isTauri() ? resolveLibraryFile(editor.getDocumentFilePath(), location.path) : null
}

const desktopCatalogs = new LibraryDocumentCatalogs()
const browserCatalogs = new LibraryDocumentCatalogs()

/**
 * The file a browser was given for `libraryId` that `location` names, by its name, which is all a
 * browser keeps of where a file is.
 */
export function keptFileFor(libraryId: string, location: FileLocation) {
  return keptLibraryFile(libraryId, basename(location.path))
}

/** The file the browser was given for `libraryId` at `location`, looked up each time it is read. */
function keptBrowserFile(libraryId: string, location: FileLocation) {
  const source = async () => {
    const kept = await keptFileFor(libraryId, location)
    if (!kept) throw new LibraryFileMissingError()
    return browserLibraryFile(kept.handle)
  }
  return {
    version: async () => (await source()).version(),
    read: async () => (await source()).read(),
    readVersioned: async () => {
      const file = await source()
      return file.readVersioned ? file.readVersioned() : { bytes: await file.read(), version: null }
    }
  }
}

/**
 * The library the file at `location` publishes for `editor`'s document: on the desktop the file
 * at its path, in a browser the file it was given for `libraryId`. One catalog a file, so its
 * read is kept.
 */
export function libraryFileCatalog(
  editor: EditorStore,
  location: FileLocation,
  libraryId: string
): LibraryDocumentCatalog | null {
  if (isTauri()) {
    const path = libraryFilePath(editor, location)
    return path ? desktopCatalogs.get(path, () => desktopLibraryFile(path)) : null
  }
  const key = libraryKey(libraryId, basename(location.path))
  return browserCatalogs.get(key, () => keptBrowserFile(libraryId, location))
}

/** A library file the person picked: by its path on the desktop, by a handle in a browser. */
export type PickedLibraryFile = { path: string } | { handle: FileSystemFileHandle }

/**
 * A library file the person picks, starting at `near` on the desktop, which gives the app that
 * file as any file picked in an Open dialog is given; null when the person cancels.
 */
export async function pickLibraryFile(near?: string): Promise<PickedLibraryFile | null> {
  const fileType = messageStores.files.get().libraryFileType
  if (isTauri()) {
    const picked = await open({
      defaultPath: near,
      filters: [{ name: fileType, extensions: ['fig'] }]
    })
    return typeof picked === 'string' ? { path: picked } : null
  }
  if (!window.showOpenFilePicker) return null
  try {
    const handles = await window.showOpenFilePicker({
      types: [{ description: fileType, accept: { 'application/octet-stream': ['.fig'] } }]
    })
    const handle = handles.at(0)
    return handle ? { handle } : null
  } catch (error) {
    if (isAbortError(error)) return null
    throw error
  }
}

/** The file `editor`'s document is saved in, as a picked library file would be; null for none. */
export function documentLibraryFile(editor: EditorStore): PickedLibraryFile | null {
  if (!usesLibraryFiles(editor)) return null
  const handle = editor.getDocumentFileHandle()
  if (handle) return { handle }
  const path = editor.getDocumentFilePath()
  return isTauri() && path ? { path } : null
}

/** The library a picked file publishes. */
export function pickedFileCatalog(picked: PickedLibraryFile): LibraryDocumentCatalog {
  return 'path' in picked
    ? desktopCatalogs.get(picked.path, () => desktopLibraryFile(picked.path))
    : new LibraryDocumentCatalog(browserLibraryFile(picked.handle))
}

/**
 * Where `editor`'s document finds a picked file: by its path from the document's folder on the
 * desktop; in a browser, which knows no paths, by its name, to say which file it was.
 */
export function pickedFileLocation(editor: EditorStore, picked: PickedLibraryFile): FileLocation {
  if ('handle' in picked) return { kind: 'file', path: picked.handle.name }
  return { kind: 'file', path: libraryFileReference(editor.getDocumentFilePath(), picked.path) }
}

/** A browser keeps another readable file of the name for the library; the message says so. */
export class LibraryFileNameTakenError extends Error {
  constructor(name: string) {
    super(messageStores['panels/libraries'].get().libraryFileNameTaken({ name }))
    this.name = 'LibraryFileNameTakenError'
  }
}

/**
 * Whether a browser keeps another file of `handle`'s name for the library, which it still reads: a
 * browser tells files apart only by name, so it would replace that one for every document that
 * uses it. A kept file it can't read any more, moved or no longer allowed, is replaced.
 */
async function anotherFileKept(libraryId: string, handle: FileSystemFileHandle): Promise<boolean> {
  const kept = await keptLibraryFile(libraryId, handle.name)
  if (!kept || (await handlesMatch(kept.handle, handle))) return false
  return kept.handle.getFile().then(
    () => true,
    () => false
  )
}

/** Keeps a picked file to offer it, and in a browser to read it again, as publishing `summary`. */
export async function keepPickedFile(
  picked: PickedLibraryFile,
  summary: LibrarySummary
): Promise<void> {
  if ('path' in picked) {
    rememberLibraryFile(picked.path, summary)
    return
  }
  if (await anotherFileKept(summary.libraryId, picked.handle)) {
    throw new LibraryFileNameTakenError(picked.handle.name)
  }
  await keepLibraryFile({ handle: picked.handle, summary })
  // The file given again is read anew, though it was changed when it was last read.
  browserCatalogs.delete(libraryKey(summary.libraryId, picked.handle.name))
}

/** The library files this computer knows, as `editor`'s document would name each. */
export async function knownLibraryFilesFor(
  editor: EditorStore
): Promise<Array<{ summary: LibrarySummary; location: FileLocation }>> {
  if (isTauri()) {
    return knownLibraryFiles().map(({ path, summary }) => ({
      summary,
      location: pickedFileLocation(editor, { path })
    }))
  }
  return (await keptLibraryFiles()).map(({ handle, summary }) => ({
    summary,
    location: { kind: 'file' as const, path: handle.name }
  }))
}

/** The file the person is told to look for: its name, from its path or as kept. */
export function libraryFileName(location: FileLocation): string {
  return basename(location.path)
}

/**
 * Points the library files a document names by a path from its folder at the same files once the
 * document is saved at `toPath` instead of `fromPath`.
 */
export function rebaseLibraryFiles(
  graph: SceneGraph,
  fromPath: string | null,
  toPath: string
): void {
  for (const [libraryId, binding] of graph.enabledLibraries) {
    if (binding.location?.kind !== 'file') continue
    const path = rebaseLibraryFile(binding.location.path, fromPath, toPath)
    if (path !== binding.location.path) {
      graph.enabledLibraries.set(libraryId, { ...binding, location: { kind: 'file', path } })
    }
  }
}

/** The library file each library of `graph` names, by library, to put back after a failed save. */
export function libraryFileLocations(graph: SceneGraph): Map<string, FileLocation> {
  const locations = new Map<string, FileLocation>()
  for (const [libraryId, { location }] of graph.enabledLibraries) {
    if (location?.kind === 'file') locations.set(libraryId, location)
  }
  return locations
}

/**
 * Puts back the library files `graph` named before a save to `plannedPath` moved them to `moved`,
 * once the save failed and the document is at `restoredPath` again. Each untouched since is put
 * back as it was; one the person changed or added meanwhile, as by Locate…, was named from the
 * planned folder, and is named from the restored one instead.
 */
export function restoreLibraryFiles(
  graph: SceneGraph,
  before: ReadonlyMap<string, FileLocation>,
  moved: ReadonlyMap<string, FileLocation>,
  paths: { plannedPath: string | null; restoredPath: string | null }
): void {
  for (const [libraryId, binding] of graph.enabledLibraries) {
    const now = binding.location
    if (now?.kind !== 'file') continue
    const untouched = moved.get(libraryId)?.path === now.path
    const path = untouched
      ? before.get(libraryId)?.path
      : rebaseLibraryFile(now.path, paths.plannedPath, paths.restoredPath)
    if (path && path !== now.path) {
      graph.enabledLibraries.set(libraryId, { ...binding, location: { kind: 'file', path } })
    }
  }
}

/**
 * Has `editor`'s document find `libraryId` in the file the person picked, where it names the
 * library already, so turning it on reads that file and not one it named before.
 */
export function placeLibraryFile(
  editor: EditorStore,
  libraryId: string,
  picked: PickedLibraryFile
): void {
  const location = pickedFileLocation(editor, picked)
  changeLibraryBindings(editor, (bindings) => {
    const binding = bindings.get(libraryId)
    if (binding && !isEqual(binding.location, location)) {
      bindings.set(libraryId, { ...binding, location })
    }
  })
}
