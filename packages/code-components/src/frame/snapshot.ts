import type { DesignDocument, DesignResourceFetch } from '@open-pencil/dom-css'
import { liveElementToDesignDocument } from '@open-pencil/dom-css/runtime/live'

/**
 * Reads a picture the component shows as the frame itself loads it: from the project's server,
 * or wherever else the frame may read. One it may not read is left out.
 */
const readPicture: DesignResourceFetch = async (url, signal) => {
  const response = await fetch(url, { signal })
  if (!response.ok) return null
  return {
    url: response.url,
    bytes: new Uint8Array(await response.arrayBuffer()),
    contentType: response.headers.get('content-type')?.split(';').at(0)?.trim() || undefined
  }
}

/**
 * What `root` holds as the frame lays it out: each element with its computed style, its box, and
 * the pictures it shows, read here, where the component's own stylesheets, fonts, and scripts
 * made it what it is.
 */
export function snapshot(root: Element): Promise<DesignDocument> {
  return liveElementToDesignDocument(root, { layout: true, fetch: readPicture })
}
