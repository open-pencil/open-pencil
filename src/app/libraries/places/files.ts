import { open } from '@tauri-apps/plugin-dialog'
import { StorageSerializers, useLocalStorage } from '@vueuse/core'
import * as v from 'valibot'

import { librarySummarySchema, type LibrarySummary } from '@open-pencil/core/library'
import type { LibraryLocation, SceneGraph } from '@open-pencil/scene-graph'

import type { EditorStore } from '@/app/editor/session'
import {
  desktopLibraryFile,
  LibraryDocumentCatalog
} from '@/app/libraries/catalog/library-document'
import { isTauri } from '@/app/tauri/env'

import { libraryFileReference, rebaseLibraryFile, resolveLibraryFile } from './paths'

export type FileLocation = Extract<LibraryLocation, { kind: 'file' }>

const MAX_KNOWN_FILES = 50

/**
 * Library files this machine has opened or published, newest first, so Browse libraries can offer
 * them. Only a list to pick from: a document finds its libraries by the paths it keeps itself.
 */
const knownFilesSchema = v.array(v.object({ path: v.string(), summary: librarySummarySchema }))

type KnownLibraryFile = v.InferOutput<typeof knownFilesSchema>[number]

const stored = useLocalStorage<unknown>('open-pencil:library-files', [], {
  serializer: StorageSerializers.object,
  writeDefaults: false
})

export function knownLibraryFiles(): KnownLibraryFile[] {
  const parsed = v.safeParse(knownFilesSchema, stored.value)
  return parsed.success ? parsed.output : []
}

/** Remembers the library file at `path`, by its absolute path, as publishing `summary`. */
export function rememberLibraryFile(path: string, summary: LibrarySummary): void {
  const others = knownLibraryFiles().filter((file) => file.path !== path)
  stored.value = [{ path, summary }, ...others].slice(0, MAX_KNOWN_FILES)
}

/** Whether the document can use library files: a desktop document, saved or not. */
export function usesLibraryFiles(editor: EditorStore): boolean {
  return isTauri() && !editor.getStorageBinding()
}

/** Where `editor`'s document finds the library file at `path`. */
export function fileLocation(editor: EditorStore, path: string): FileLocation {
  return { kind: 'file', path: libraryFileReference(editor.getDocumentFilePath(), path) }
}

/** The absolute path of the library file `location` names for `editor`'s document. */
export function libraryFilePath(editor: EditorStore, location: FileLocation): string | null {
  return resolveLibraryFile(editor.getDocumentFilePath(), location.path)
}

const catalogs = new Map<string, LibraryDocumentCatalog>()

/** The library the file at `path` publishes; one catalog a path, so its read is kept. */
export function libraryFileCatalog(path: string): LibraryDocumentCatalog {
  let catalog = catalogs.get(path)
  if (!catalog) {
    catalog = new LibraryDocumentCatalog(desktopLibraryFile(path))
    catalogs.set(path, catalog)
  }
  return catalog
}

/**
 * A library file the person picks on the desktop, which gives the editor that file as any file
 * picked in an Open dialog is given; null when the person cancels.
 */
export async function pickLibraryFile(): Promise<string | null> {
  const picked = await open({ filters: [{ name: 'Library file', extensions: ['fig'] }] })
  return typeof picked === 'string' ? picked : null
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
