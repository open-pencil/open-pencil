import { invoke } from '@tauri-apps/api/core'
import { useLocalStorage } from '@vueuse/core'
import { uniqBy } from 'es-toolkit'
import { basename } from 'pathe'
import * as v from 'valibot'
import { computed } from 'vue'

import { DOCUMENT_EXTENSIONS } from '@open-pencil/core/io'
import type { DocumentKind } from '@open-pencil/scene-graph'

import {
  DEFAULT_STORAGE_PROFILE,
  storageLocationOf,
  storageProfileId,
  type StorageDocumentBinding,
  type StorageProviderID
} from '@/app/integrations/storage'
import { isTauri } from '@/app/tauri/env'

import { recentFilesLimit } from './preferences'
import { recentDocumentViewSchema } from './schema'
import { clearRecentFileThumbnails } from './thumbnails'

const RECENT_DOCUMENTS_STORAGE_KEY = 'open-pencil:recent-documents'

export type RecentDocumentView = v.InferOutput<typeof recentDocumentViewSchema>

export interface RecentLocalDocument {
  id: string
  kind: 'local'
  path: string
  name: string
  updatedAt: string
  /** A design or a board; entries recorded before this was kept have none. */
  documentKind?: DocumentKind
  view?: RecentDocumentView
}

export interface RecentStorageDocument {
  id: string
  kind: 'storage'
  providerId: StorageProviderID
  profileId?: string
  containerId?: string
  documentId: string
  name: string
  updatedAt: string
  /** A design or a board; entries recorded before this was kept have none. */
  documentKind?: DocumentKind
  view?: RecentDocumentView
}

export type RecentDocument = RecentLocalDocument | RecentStorageDocument

export const recentDocuments = useLocalStorage<RecentDocument[]>(RECENT_DOCUMENTS_STORAGE_KEY, [])

function fileName(path: string): string {
  return basename(path) || path
}

function localDocumentId(path: string): string {
  return `local:${path}`
}

function storageDocumentId(binding: StorageDocumentBinding): string {
  const profileId = storageProfileId(binding)
  // Documents of single-account providers keep the IDs they had before profiles existed.
  return profileId === DEFAULT_STORAGE_PROFILE
    ? `storage:${binding.providerId}:${binding.documentId}`
    : `storage:${binding.providerId}:${profileId}:${binding.documentId}`
}

/** The longest path Windows opens without the verbatim `\\?\` prefix. */
const WINDOWS_MAX_PATH = 260
const VERBATIM_PREFIX = '\\\\?\\'

/**
 * A file recorded under a verbatim Windows path (`\\?\C:\…`), as releases before 0.19 kept the ones
 * opened from Explorer, under the path the Open dialog gives it, so the two are one entry. A path
 * too long to open without the prefix keeps it.
 */
function withPlainPath(document: RecentDocument): RecentDocument {
  if (document.kind !== 'local' || !document.path.startsWith(VERBATIM_PREFIX)) return document
  const path = document.path.slice(VERBATIM_PREFIX.length)
  if (!/^[a-z]:\\/i.test(path) || path.length >= WINDOWS_MAX_PATH) return document
  return { ...document, id: localDocumentId(path), path }
}

function normalizedRecentDocuments(): RecentDocument[] {
  return uniqBy(recentDocuments.value.map(withPlainPath), (document) => document.id).slice(
    0,
    recentFilesLimit.value
  )
}

export const recentFiles = computed<RecentDocument[]>(normalizedRecentDocuments)

export const recentLocalFilePaths = computed<string[]>(() =>
  normalizedRecentDocuments().flatMap((document) =>
    document.kind === 'local' ? [document.path] : []
  )
)

function remember(document: RecentDocument): void {
  const recents = normalizedRecentDocuments()
  const others = recents.filter((recent) => recent.id !== document.id)
  const previous = recents.find((recent) => recent.id === document.id)
  // Opening or saving a document again keeps the view it was left at.
  const view = document.view ?? previous?.view
  recentDocuments.value = [view ? { ...document, view } : document, ...others].slice(
    0,
    recentFilesLimit.value
  )
}

/**
 * The recent-files id of an open document: a stored one by its binding, a file by its path; none
 * for a document that is neither, which recent files do not list.
 */
export function recentDocumentIdOf(
  path: string | null,
  binding: StorageDocumentBinding | null
): string | null {
  if (binding) return storageDocumentId(binding)
  return path ? localDocumentId(path) : null
}

/** Keeps the view a listed document was left at, without moving it up the list. */
export function rememberRecentDocumentView(id: string, view: RecentDocumentView): void {
  if (!recentDocuments.value.some((document) => document.id === id)) return
  recentDocuments.value = recentDocuments.value.map((document) =>
    document.id === id ? { ...document, view } : document
  )
}

/** The view a listed document was left at, if one was kept and stored intact. */
export function recentDocumentView(id: string): RecentDocumentView | null {
  const view: unknown = recentDocuments.value.find((document) => document.id === id)?.view
  const parsed = v.safeParse(recentDocumentViewSchema, view)
  return parsed.success ? parsed.output : null
}

/** What a file on this device is by its name; a design when its extension says nothing else. */
function localDocumentKind(path: string): DocumentKind {
  const lower = path.toLowerCase()
  if (lower.endsWith(`.${DOCUMENT_EXTENSIONS.board}`)) return 'board'
  return lower.endsWith(`.${DOCUMENT_EXTENSIONS.slides}`) ? 'slides' : 'design'
}

/**
 * A recent file's kind: as recorded, or for one recorded before kinds were, by its name on this
 * device and as a design elsewhere, as storage lists files whose kind they do not know.
 */
export function recentDocumentKind(document: RecentDocument): DocumentKind {
  if (document.documentKind) return document.documentKind
  return document.kind === 'local' ? localDocumentKind(document.path) : 'design'
}

/** Remembers a file opened or saved on this device, as the kind the opened document is. */
export function rememberRecentFile(path: string, documentKind: DocumentKind): void {
  remember({
    id: localDocumentId(path),
    kind: 'local',
    path,
    name: fileName(path),
    updatedAt: new Date().toISOString(),
    documentKind
  })
}

export function rememberRecentStorageDocument(
  binding: StorageDocumentBinding,
  name: string,
  documentKind: DocumentKind
): void {
  remember({
    id: storageDocumentId(binding),
    kind: 'storage',
    ...storageLocationOf(binding),
    documentId: binding.documentId,
    name,
    updatedAt: new Date().toISOString(),
    documentKind
  })
}

export function forgetRecentDocument(id: string): void {
  recentDocuments.value = normalizedRecentDocuments().filter((document) => document.id !== id)
}

export function forgetRecentFile(path: string): void {
  forgetRecentDocument(localDocumentId(path))
}

export function forgetRecentStorageDocument(binding: StorageDocumentBinding): void {
  forgetRecentDocument(storageDocumentId(binding))
}

/** Forgets the stored documents of one storage profile, such as a Cloud server signed out of. */
export function forgetRecentStorageProfile(providerId: StorageProviderID, profileId: string): void {
  recentDocuments.value = normalizedRecentDocuments().filter(
    (document) =>
      document.kind !== 'storage' ||
      document.providerId !== providerId ||
      storageProfileId(document) !== profileId
  )
}

/** An entry as it was when checked: one opened or saved again since then is a new version. */
function entryVersion(document: RecentDocument): string {
  return `${document.id}\0${document.updatedAt}`
}

/**
 * Forgets files on this device that the system says are gone. A path it cannot look up for another
 * reason is kept, and so is an entry opened or saved again while the check ran.
 */
export async function forgetMissingRecentFiles(): Promise<void> {
  if (!isTauri()) return
  const checked = recentDocuments.value.filter((document) => document.kind === 'local')
  if (checked.length === 0) return
  let missingPaths: string[]
  try {
    missingPaths = await invoke<string[]>('missing_recent_files', {
      paths: checked.map((document) => document.path)
    })
  } catch (error) {
    console.warn('[Recent files] Could not check for missing files', error)
    return
  }
  const missing = new Set(missingPaths)
  const gone = new Set(checked.filter((document) => missing.has(document.path)).map(entryVersion))
  if (gone.size === 0) return
  recentDocuments.value = recentDocuments.value.filter(
    (document) => !gone.has(entryVersion(document))
  )
}

export async function clearRecentFiles(): Promise<void> {
  recentDocuments.value = []
  await clearRecentFileThumbnails()
}

export function recentLocalFileAt(index: number): string | null {
  return recentLocalFilePaths.value[index] ?? null
}
