import { parseCloudEmbedPath } from '@open-pencil/cloud/contract'

/**
 * What an embed shows: a document shared by link, one of the community gallery's, or one a
 * connected app's widget shows with a view ticket.
 */
export type EmbedSource =
  | { kind: 'share'; shareId: string; secret: string }
  | { kind: 'community'; documentId: string; versionId: string | null }
  | { kind: 'view'; documentId: string; ticket: string }

/** The document an embed's address names, or null for an address that names none. */
export function readEmbedSource(url: URL): EmbedSource | null {
  const path = parseCloudEmbedPath(url.pathname)
  // A share's secret and a view ticket stay in the fragment, which no request carries.
  const fragment = url.hash.slice(1)
  switch (path?.kind) {
    case 'share':
      return fragment ? { kind: 'share', shareId: path.id, secret: fragment } : null
    case 'view':
      return fragment ? { kind: 'view', documentId: path.id, ticket: fragment } : null
    case 'community':
      return { kind: 'community', documentId: path.id, versionId: url.searchParams.get('version') }
    default:
      return null
  }
}

/** The document is not shared with whoever has the link, or not without signing in. */
export class EmbedUnavailableError extends Error {
  constructor(options?: ErrorOptions) {
    super('The embedded document is not available', options)
    this.name = 'EmbedUnavailableError'
  }
}
