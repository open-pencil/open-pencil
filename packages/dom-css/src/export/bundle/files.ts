import type { DesignElement, DesignNode } from '#dom-css/types'

import { parseDataURL } from '@open-pencil/scene-graph/images'

import { LOTTIE_SOURCE_ATTRIBUTE } from '../lottie'

export interface ExportHTMLFile {
  path: string
  content: string | Uint8Array
}

/** The file extension of each raster type a bundle moves out of the page. */
const IMAGE_EXTENSIONS: Partial<Record<string, string>> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/avif': 'avif'
}

/** The file extension of each animation type a bundle moves out of the page. */
const ANIMATION_EXTENSIONS: Partial<Record<string, string>> = {
  'application/json': 'json',
  'application/zip+dotlottie': 'lottie'
}

interface FileKind {
  folder: string
  name: string
  extensions: Partial<Record<string, string>>
}

const IMAGES: FileKind = { folder: 'images', name: 'image', extensions: IMAGE_EXTENSIONS }
const ANIMATIONS: FileKind = {
  folder: 'animations',
  name: 'animation',
  extensions: ANIMATION_EXTENSIONS
}

/** The attributes naming a file a bundle moves out of the page, with the kind of file each names. */
const FILE_ATTRIBUTES: ReadonlyMap<string, FileKind> = new Map([
  ['src', IMAGES],
  [LOTTIE_SOURCE_ATTRIBUTE, ANIMATIONS]
])

/** A background's inline picture, in the projection's quotes or those a CSS printer gives it. */
const INLINE_IMAGE = /url\((?:"(data:image\/[^"]+)"|'(data:image\/[^']+)')\)/g

/** Pictures and animations a page inlines as data URLs, to move into files beside it. */
export interface AssetFiles {
  /** `node` with every data URL it can move named by its file's path, the rest left as it is. */
  extract: (node: DesignNode) => DesignNode
  /** A stylesheet with the same done to its `url()`s, named from the page, or from `folder` in it. */
  extractCSS: (css: string, folder?: string) => string
  /** The files moved so far, one per distinct data URL. */
  files: ExportHTMLFile[]
}

/**
 * Moves inline pictures and animations into files under `assetBasePath`, each named once however
 * many elements show it, across every node given to `extract`. Documents can come from parsed
 * HTML. Only a type a file extension names moves to a file: an SVG could run script when its file
 * is opened on the site's origin, and the rest, such as a data URL that does not decode, stays
 * inline.
 */
export function assetFiles(assetBasePath: string): AssetFiles {
  const files: ExportHTMLFile[] = []
  const paths = new Map<string, string>()
  const counts = new Map<string, number>()

  const pathFor = (value: string, kind: FileKind): string | undefined => {
    const known = paths.get(value)
    if (known) return known
    const file = parseDataURL(value)
    const extension = file && kind.extensions[file.mimeType]
    if (!file || !extension) return undefined
    const count = (counts.get(kind.folder) ?? 0) + 1
    counts.set(kind.folder, count)
    const path = `${assetBasePath}/${kind.folder}/${kind.name}-${count}.${extension}`
    paths.set(value, path)
    files.push({ path, content: file.bytes })
    return path
  }

  const extractElement = (node: DesignElement): DesignElement => {
    let attrs = node.attrs
    for (const [name, value] of Object.entries(node.attrs)) {
      const kind = FILE_ATTRIBUTES.get(name)
      const path = kind && pathFor(value, kind)
      if (path) attrs = { ...attrs, [name]: path }
    }
    // A shader's still frame is an `<img>` the serializer draws behind the layer's content.
    const frame = node.shader?.frame && pathFor(node.shader.frame, IMAGES)
    return {
      ...node,
      attrs,
      ...(frame && node.shader && { shader: { ...node.shader, frame } }),
      children: node.children.map(extract)
    }
  }

  const extract = (node: DesignNode): DesignNode =>
    node.type === 'text' ? node : extractElement(node)

  const extractCSS = (css: string, folder?: string) =>
    css.replace(INLINE_IMAGE, (declared, double?: string, single?: string) => {
      const path = pathFor(double ?? single ?? '', IMAGES)
      if (!path) return declared
      const inFolder = folder !== undefined && path.startsWith(`${folder}/`)
      return `url("${inFolder ? path.slice(folder.length + 1) : path}")`
    })

  return { extract, extractCSS, files }
}
