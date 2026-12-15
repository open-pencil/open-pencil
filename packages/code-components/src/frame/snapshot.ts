import type { DesignDocument } from '@open-pencil/dom-css'
import { liveElementToDesignDocument } from '@open-pencil/dom-css/runtime/live'

/**
 * What `root` holds as the frame lays it out: each element with its computed style and its box,
 * read here, where the component's own stylesheets, fonts, and scripts made it what it is.
 */
export function snapshot(root: Element): Promise<DesignDocument> {
  return liveElementToDesignDocument(root, { layout: true })
}
