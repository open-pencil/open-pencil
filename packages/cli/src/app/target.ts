import type { AutomationDocumentSummary } from '@open-pencil/core/tools'

import { rpc } from '#cli/app/client'
import { printError } from '#cli/format'

/** The document and page the running app resolved for a command. */
export type AppTarget = {
  documentId: string
  documentName: string
  path?: string
  pageId: string
  pageName: string
}

export type AppTargetCLIArgs = {
  'document-id'?: string
  'page-id'?: string
}

/** A page named by `--page` or by `--page-id`, as a command that runs on one page takes it. */
export type PageCLIArgs = AppTargetCLIArgs & { page?: string }

/** A page `--page` names by its name, or `--page-id` by its ID. */
export type RequestedPage = { name: string } | { id: string }

export type AppTargetRPCArgs = {
  document_id?: string
  page_id?: string
}

export const appTargetOptions = {
  'document-id': {
    type: 'string',
    description: 'Target OpenPencil document/tab ID when connected to the running app',
    required: false
  },
  'page-id': {
    type: 'string',
    description: 'Target page ID when connected to the running app',
    required: false
  }
} as const

/** The arguments of a command that reads a whole file or the running app's document. */
export const documentArgs = {
  file: {
    type: 'positional',
    description: 'Document file path (omit to connect to running app)',
    required: false
  },
  ...appTargetOptions,
  json: { type: 'boolean', description: 'Output as JSON' }
} as const

/**
 * The app target options plus `--page`, for a command that runs on one page of a file or of the
 * running app alike; `fallback` is what the command reads without either page option.
 */
export function pageOptions(fallback: string) {
  return {
    ...appTargetOptions,
    page: {
      type: 'string',
      description: `Page name (default: ${fallback})`,
      required: false
    },
    'page-id': {
      type: 'string',
      description: `Page ID, as \`openpencil pages\` lists it (default: ${fallback})`,
      required: false
    }
  } as const
}

/** The page `--page` or `--page-id` names; passing both is an error. */
export function requestedPage(args: PageCLIArgs): RequestedPage | undefined {
  if (args.page && args['page-id']) {
    printError('--page and --page-id cannot be used together.')
    process.exit(1)
  }
  if (args['page-id']) return { id: args['page-id'] }
  if (args.page) return { name: args.page }
  return undefined
}

export function appTargetRPCArgs(args: AppTargetCLIArgs): AppTargetRPCArgs {
  const target: AppTargetRPCArgs = {}
  if (args['document-id']) target.document_id = args['document-id']
  if (args['page-id']) target.page_id = args['page-id']
  return target
}

/**
 * The app addresses pages by ID, so a page is looked up in the target document, which the
 * command then names too, so switching tabs meanwhile does not move it to another document.
 * `describe` names the page `pick` chose when it finds none.
 */
async function appDocumentPage(
  documentId: string | undefined,
  pick: (
    pages: AutomationDocumentSummary['pages']
  ) => AutomationDocumentSummary['pages'][number] | undefined,
  describe: string
): Promise<Required<AppTargetRPCArgs>> {
  const { documents } = await rpc<{ documents: AutomationDocumentSummary[] }>('list_documents')
  const document = documents.find((doc) => (documentId ? doc.id === documentId : doc.active))
  if (!document) {
    printError(documentId ? `Document "${documentId}" not found.` : 'No active document.')
    process.exit(1)
  }
  const page = pick(document.pages)
  if (!page) {
    const available = document.pages.map((candidate) => `"${candidate.name}"`).join(', ')
    printError(`${describe} not found. Available pages: ${available || 'none'}.`)
    process.exit(1)
  }
  return { document_id: document.id, page_id: page.id }
}

function appNamedPage(documentId: string | undefined, pageName: string) {
  return appDocumentPage(
    documentId,
    (pages) => pages.find((candidate) => candidate.name === pageName),
    `Page "${pageName}"`
  )
}

/**
 * The app target of a command that, without `--page` or `--page-id`, works on the document's
 * first page, as it does on a file, rather than on the page the app shows.
 */
export async function appPageOrFirstRPCArgs(args: PageCLIArgs): Promise<AppTargetRPCArgs> {
  if (requestedPage(args)) return appPageTargetRPCArgs(args)
  return appDocumentPage(args['document-id'], (pages) => pages[0], 'First page')
}

/** The app target of a command that takes `--page` or `--page-id`, with a page name made an ID. */
export async function appPageTargetRPCArgs(args: PageCLIArgs): Promise<AppTargetRPCArgs> {
  const page = requestedPage(args)
  if (page && 'name' in page) return appNamedPage(args['document-id'], page.name)
  return appTargetRPCArgs(args)
}
