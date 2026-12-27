import type { PenDocument, PenNode } from './schema'

/** A page of a document, with the layers on it. */
export interface PenPage {
  name: string
  children: PenNode[]
}

/**
 * A document's pages: its `page` layers, as pen.dev writes from schema 2.26 on, or one page
 * holding every layer of an older document, named after the first.
 */
export function penPages(doc: PenDocument): PenPage[] {
  if (doc.children.length > 0 && doc.children.every((node) => node.type === 'page')) {
    return doc.children.map((page, index) => ({
      name: page.name ?? `Page ${index + 1}`,
      children: page.children ?? []
    }))
  }
  return [{ name: doc.children[0]?.name ?? 'Page 1', children: doc.children }]
}
