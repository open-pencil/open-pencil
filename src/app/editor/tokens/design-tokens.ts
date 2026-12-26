import { partition, uniq } from 'es-toolkit/array'
import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from 'fflate'

import {
  DESIGN_SPEC_NAME,
  designSystemMarkdown,
  readTokenSources,
  writeDesignMarkdown
} from '@open-pencil/core/io/formats/design-md'
import {
  exportDesignTokens,
  type DesignTokenBundle,
  type DesignTokenIssue,
  type DesignTokenSourceFile
} from '@open-pencil/core/io/formats/design-tokens'

import { saveExportedFile } from '@/app/document/export/files'
import { downloadBlob } from '@/app/document/io/browser'
import type { EditorStore } from '@/app/editor/active-store'
import { pastePoint } from '@/app/editor/clipboard/paste/content'
import { copyPendingText } from '@/app/editor/clipboard/text'
import { notificationMessages } from '@/app/i18n/notifications'
import { toast } from '@/app/shell/ui'

/**
 * What a token archive's files may unpack to, far more than any design system's tokens take; a
 * small archive can otherwise inflate to gigabytes.
 */
export const MAX_UNPACKED_BYTES = 100 * 1024 * 1024

/** Files a token import reads: JSON token files, archives of them, or a DESIGN.md. */
export const DESIGN_TOKEN_FILE_ACCEPT = '.json,.tokens,.zip,.md'

/**
 * Whether a file is a design token file by its name: the `.tokens` and `.tokens.json` token
 * files and the `.resolver.json` resolvers of the W3C format. Other JSON may be anything.
 */
export function isDesignTokenFileName(name: string): boolean {
  return /\.(tokens|tokens\.json|resolver\.json)$/i.test(name)
}

/** Whether a file is a DESIGN.md, which the format names by its file name, as README.md is. */
export function isDesignMarkdownFileName(name: string): boolean {
  return name.toLowerCase() === 'design.md'
}

/** Whether a path inside a picked folder is outside its hidden folders, such as `.cache/`. */
function isVisible(path: string): boolean {
  return !path.split('/').some((part) => part.startsWith('.'))
}

function isTokenFile(path: string): boolean {
  return /\.(json|tokens)$/i.test(path) && isVisible(path)
}

function issueName(issue: DesignTokenIssue): string {
  if (issue.kind === 'unsupported-effect' || issue.kind === 'ambiguous-reference')
    return issue.style
  return issue.token
}

/**
 * Saves the document's variables and styles as W3C design tokens: a zip of one file per
 * collection mode, the styles, and the resolver that combines them.
 */
export async function exportDesignTokenArchive(store: EditorStore): Promise<void> {
  const { files, issues } = exportDesignTokens(store.graph)
  const entries: Zippable = {}
  for (const file of files)
    entries[file.path] = strToU8(`${JSON.stringify(file.content, null, 2)}\n`)
  await saveExportedFile(
    zipSync(entries),
    `${store.state.documentName || 'Design'} tokens.zip`,
    'Design tokens',
    '.zip',
    'application/zip',
    downloadBlob
  )
  const [ambiguous, leftOut] = partition(issues, (issue) => issue.kind === 'ambiguous-reference')
  const names = (list: DesignTokenIssue[]) => uniq(list.map(issueName)).join(', ')
  if (leftOut.length > 0)
    toast.warning(notificationMessages.get().designTokensLeftOut({ names: names(leftOut) }))
  if (ambiguous.length > 0)
    toast.warning(notificationMessages.get().designTokensAmbiguous({ names: names(ambiguous) }))
}

/** A file's path below the folder it was picked in: that folder may be hidden, its entries not. */
function insidePickedFolder(file: File): string {
  const path = file.webkitRelativePath
  return path ? path.slice(path.indexOf('/') + 1) : file.name
}

/** A token archive's token files, refused once they declare more than one may unpack to. */
function unzipTokenFiles(archive: ArrayBuffer): Record<string, Uint8Array> {
  let unpacked = 0
  return unzipSync(new Uint8Array(archive), {
    // Counted before each entry inflates: a stored one copies `size` bytes, whatever it declares.
    filter: ({ name, size, originalSize }) => {
      if (!isTokenFile(name)) return false
      unpacked += Math.max(size, originalSize)
      if (unpacked > MAX_UNPACKED_BYTES) {
        throw new Error('This archive unpacks to more than 100 MB and cannot be imported.')
      }
      return true
    }
  })
}

/**
 * Picked files as token sources: JSON as it is, archives unpacked. A folder's files keep their
 * paths inside it, which is how a resolver's `$ref`s and per-folder collections find them.
 */
async function readDesignTokenFiles(files: readonly File[]): Promise<DesignTokenSourceFile[]> {
  const sources: DesignTokenSourceFile[] = []
  for (const file of files) {
    const path = file.webkitRelativePath || file.name
    // A zip picked on its own is a token archive; one sitting in a picked folder is
    // incidental to it (e.g. an unrelated download) and must not abort the import.
    if (/\.zip$/i.test(file.name) && !file.webkitRelativePath) {
      for (const [name, bytes] of Object.entries(unzipTokenFiles(await file.arrayBuffer())))
        sources.push({ path: name, text: strFromU8(bytes) })
    } else if (
      (isDesignMarkdownFileName(file.name) && isVisible(insidePickedFolder(file))) ||
      (/\.(md|markdown)$/i.test(file.name) && !file.webkitRelativePath)
    ) {
      // Markdown picked on its own is a DESIGN.md, and so is one named so in a folder; other
      // Markdown in a folder is likely a README.
      sources.push({ path, text: await file.text() })
    } else if (isTokenFile(insidePickedFolder(file))) {
      sources.push({ path, text: await file.text() })
    }
  }
  return sources
}

/** What picked token files, folders, or archives of them would define in the document. */
export async function readDesignTokenImport(files: readonly File[]): Promise<DesignTokenBundle> {
  // Files that cannot be read leave the reader unloaded.
  const sources = await readDesignTokenFiles(files)
  return readTokenSources(sources)
}

/** Copy the document's tokens as a DESIGN.md, and name what it had no place for. */
export async function copyDesignMarkdown(store: EditorStore): Promise<void> {
  // The clipboard write starts while the click still allows it, before the Markdown is written.
  const written = writeDesignMarkdown(store.graph)
  await copyPendingText(
    written.then((result) => result.markdown),
    'DESIGN.md'
  )
  const { issues } = await written
  if (issues.length === 0) return
  const names = uniq(issues.map((issue) => issue.name)).join(', ')
  toast.warning(notificationMessages.get().designTokensLeftOut({ names }))
}

/**
 * Places a DESIGN.md spec made from the document in view: front matter of its tokens and
 * DESIGN.md's sections, its tokens showing their values, as one undo step, and closes the window.
 */
export async function placeDesignSystemSpec(store: EditorStore): Promise<void> {
  const { markdown, issues } = await designSystemMarkdown(store.graph, DESIGN_SPEC_NAME)
  store.state.variablesOpen = false
  await store.placeSpecMarkdown(store.state.currentPageId, pastePoint(store), markdown, {
    name: DESIGN_SPEC_NAME,
    designSystem: true
  })
  // What its front matter leaves out, such as other modes, as Copy as DESIGN.md names it.
  if (issues.length === 0) return
  const names = uniq(issues.map((issue) => issue.name)).join(', ')
  toast.warning(notificationMessages.get().designTokensLeftOut({ names }))
}
