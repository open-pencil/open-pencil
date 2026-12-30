import { NON_RENDERED_TAGS } from '../import/rendered'
import { joinAdjacentText } from '../import/text/adjacent'
import type { CSSComputeOptions, DesignDocument, DesignNode, DesignResourceFetch } from '../types'
import { copyComputedStyles, domNodeToDesignNode } from './browser'
import { attachImages } from './resources'

const NON_RENDERED_SELECTOR = [...NON_RENDERED_TAGS].join(',')

/**
 * What a live element holds as a styled document, read in the page it is in: every element's
 * computed style, and with `layout` its box from `root`'s top-left, under the page's own
 * stylesheets, fonts, and viewport. It is for a page that already runs what it shows, such as a
 * mounted component, where writing the markup into another document would lay it out a second
 * time without what scripts styled.
 *
 * Reading leaves marks: generated content becomes elements, and stylesheets come and go. They
 * land on a copy of `root`, laid out after it for as long as the read takes, so whatever renders
 * into `root` never meets them; boxes placed against the viewport are measured from `root`, as
 * they show beside it. A clone takes what each field holds now, typed or set by a script, as the
 * HTML standard's cloning steps for `input` and `textarea` copy it, but not what was drawn on a
 * canvas. With `fetch`, the pictures its images and backgrounds show are read and go with their
 * elements.
 */
export async function liveElementToDesignDocument(
  root: Element,
  options: CSSComputeOptions & { fetch?: DesignResourceFetch } = {}
): Promise<DesignDocument> {
  const view = root.ownerDocument.defaultView
  if (!view) throw new TypeError('A live element is read in a document shown in a window')
  const copy = root.cloneNode(true) as Element
  // Elements a document never draws pair with nothing; the originals still style the page.
  for (const unseen of Array.from(copy.querySelectorAll(NON_RENDERED_SELECTOR))) unseen.remove()
  // The stylesheets a read adds go beside the copy, not among its children, and leave with it.
  const sheets = root.ownerDocument.createElement('div')
  sheets.hidden = true
  root.after(copy, sheets)
  try {
    const document: DesignDocument = {
      type: 'document',
      children: joinAdjacentText(
        Array.from(copy.childNodes)
          .map(domNodeToDesignNode)
          .filter((node): node is DesignNode => node !== null)
      )
    }
    const copied = await copyComputedStyles(view, document, copy, options, {
      origin: copy,
      styleRoot: sheets,
      viewportOrigin: root
    })
    await attachImages(copied.images, options.fetch, copied.backgrounds)
    return copied.document
  } finally {
    copy.remove()
    sheets.remove()
  }
}
