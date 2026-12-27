import type { DesignElement, DesignNode, DesignStyleDeclaration } from '#dom-css/types'
import { mapValues } from 'es-toolkit/object'

import { parseDataURL } from '@open-pencil/scene-graph/images'

import { dataURLToCSS } from '../css'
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
/** Pictures the projection drew itself: an SVG among them holds no script, so it is a file too. */
const DRAWN_IMAGES: FileKind = {
  ...IMAGES,
  extensions: { ...IMAGE_EXTENSIONS, 'image/svg+xml': 'svg' }
}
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
  /**
   * `node` with every data URL it can move named by its file's path. A style names files from the
   * assets folder, where the stylesheet it goes to is, and a picture that stays inline by a custom
   * property of `inlineImages`, so a Tailwind class never holds the picture itself.
   */
  extract: (node: DesignNode) => DesignNode
  /** A stylesheet with the same done to its `url()`s, named from the page, or from `folder` in it. */
  extractCSS: (css: string, folder?: string) => string
  /** The rule that declares the pictures `extract` left inline in styles; empty without any. */
  inlineImages: () => string
  /** The files moved so far, one per distinct data URL. */
  files: ExportHTMLFile[]
}

/**
 * Moves inline pictures and animations into files under `assetBasePath`, each named once however
 * many elements show it, across every node given to `extract`. Documents can come from parsed
 * HTML. Only a type a file extension names moves to a file: an SVG could run script when its file
 * is opened on the site's origin, unless the projection drew it, and the rest, such as a data URL
 * that does not decode, stays inline.
 */
export function assetFiles(assetBasePath: string): AssetFiles {
  const files: ExportHTMLFile[] = []
  const paths = new Map<string, string>()
  const counts = new Map<string, number>()
  const inline = new Map<string, string>()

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

  const inStylesheet = (path: string, folder?: string) =>
    folder !== undefined && path.startsWith(`${folder}/`) ? path.slice(folder.length + 1) : path

  const inlineProperty = (url: string): string => {
    const name = inline.get(url) ?? `--op-image-${inline.size + 1}`
    inline.set(url, name)
    return `var(${name})`
  }

  const extractStyle = (node: DesignElement): DesignStyleDeclaration | undefined =>
    node.inlineStyle &&
    mapValues(node.inlineStyle, (value, property) =>
      value.replace(INLINE_IMAGE, (declared) => {
        const url = declared.slice(5, -2)
        // A browser refuses a mask from a file when the page itself is opened from one.
        if (property === 'mask-image') return inlineProperty(url)
        // Only a layer the projection drew has its scene node; a parsed page's elements have none.
        const path = pathFor(url, node.sourceSceneNode ? DRAWN_IMAGES : IMAGES)
        return path ? `url("${inStylesheet(path, assetBasePath)}")` : inlineProperty(url)
      })
    )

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
      inlineStyle: extractStyle(node),
      ...(frame && node.shader && { shader: { ...node.shader, frame } }),
      children: node.children.map(extract)
    }
  }

  const extract = (node: DesignNode): DesignNode =>
    node.type === 'text' ? node : extractElement(node)

  const extractCSS = (css: string, folder?: string) =>
    css.replace(INLINE_IMAGE, (declared, double?: string, single?: string) => {
      const path = pathFor(double ?? single ?? '', IMAGES)
      return path ? `url("${inStylesheet(path, folder)}")` : declared
    })

  const inlineImages = () => {
    const declarations = Array.from(inline, ([url, name]) => `${name}:${dataURLToCSS(url)}`)
    return declarations.length > 0 ? `:root{${declarations.join(';')}}` : ''
  }

  return { extract, extractCSS, inlineImages, files }
}
