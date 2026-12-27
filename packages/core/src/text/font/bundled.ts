import { parseFontStyle, type FontFaceStyle } from '@open-pencil/scene-graph/font-style'
import { DEADLINE_MS } from '@open-pencil/std/timing'

import { IS_BROWSER } from '#core/constants'
import { servesRuntimeAsset, unservedRuntimeAssetMessage } from '#core/runtime-assets/served'

/** Inter's weights, each drawn from Inter's variable files at its named instance. */
const INTER_WEIGHTS = [
  'Thin',
  'ExtraLight',
  'Light',
  'Regular',
  'Medium',
  'SemiBold',
  'Bold',
  'ExtraBold',
  'Black'
]

/** The font files bundled in `@open-pencil/core/assets`, by family and style key. */
const BUNDLED_FONTS: Record<string, string> = {
  ...Object.fromEntries(INTER_WEIGHTS.map((weight) => [`Inter|${weight}`, '/InterVariable.ttf'])),
  ...Object.fromEntries(
    INTER_WEIGHTS.map((weight) => [`Inter|${weight} Italic`, '/InterVariable-Italic.ttf'])
  ),
  'Noto Naskh Arabic|Regular': '/NotoNaskhArabic-Regular.ttf',
  'OpenPencil Emoji Metrics|Regular': '/OpenPencilEmojiMetrics-Regular.ttf'
}

/** An Inter weight's named instance in the italic file: `Italic`, `SemiBold Italic`. */
function italicInstance(weight: string): string {
  return weight === 'Regular' ? 'Italic' : `${weight} Italic`
}

/** A PostScript name of Inter's variable files: the default instance's is the prefix alone. */
function interPostScriptName(prefix: string, weight: string): string {
  return weight === 'Regular' ? prefix : `${prefix}-${weight}`
}

/**
 * The bundled faces by the PostScript names their fonts give them, which design files name faces
 * by, each with the family and style that loads it (`packages/core/tests/text/font/bundled.test.ts`).
 */
const BUNDLED_POSTSCRIPT_NAMES: ReadonlyMap<string, FontFaceStyle> = new Map([
  ...INTER_WEIGHTS.map((weight) => bundledFace('InterVariable', weight, 'Inter', weight)),
  ...INTER_WEIGHTS.map((weight) =>
    bundledFace('InterVariableItalic', weight, 'Inter', italicInstance(weight))
  ),
  [
    'NotoNaskhArabic-Regular',
    { family: 'Noto Naskh Arabic', style: 'Regular', weight: 400, italic: false }
  ]
])

/** A bundled Inter instance by its PostScript name, at the weight and slant its name gives. */
function bundledFace(
  prefix: string,
  weight: string,
  family: string,
  style: string
): [string, FontFaceStyle] {
  return [interPostScriptName(prefix, weight), { family, style, ...parseFontStyle(style) }]
}

/**
 * Maps a bundled font's file name (`InterVariable.ttf`) to the URL it loads from. Mirrors
 * CanvasKit's `locateFile`: a browser fetches the URL, by default at the site root, where the host
 * is expected to serve `@open-pencil/core/assets`; elsewhere it is a `file:` URL, by default beside
 * this package, which a compiled program points at its embedded copy.
 */
export type BundledFontLocator = (file: string) => string

const defaultBundledFontLocator: BundledFontLocator = (file) =>
  IS_BROWSER
    ? `/${file}`
    : new URL(`assets/${file}`, import.meta.resolve('@open-pencil/core/package.json')).href

/** The bundled fonts: which file draws each face, and reading the files where the host put them. */
export class BundledFonts {
  private locate: BundledFontLocator = defaultBundledFontLocator
  private readonly requests = new Map<string, Promise<ArrayBuffer | null>>()

  /** Lets a host that bundles `@open-pencil/core/assets` itself say where each file ended up. */
  setLocator(locate: BundledFontLocator | null): void {
    this.locate = locate ?? defaultBundledFontLocator
  }

  /** The file that draws a face, or nothing for a face not bundled. */
  file(family: string, style: string): string | undefined {
    return BUNDLED_FONTS[`${family}|${style}`]
  }

  /** The bundled face a PostScript name names, or `null` for one not bundled. */
  postScriptFace(postscriptName: string): FontFaceStyle | null {
    return BUNDLED_POSTSCRIPT_NAMES.get(postscriptName) ?? null
  }

  /** The style keys a family's bundled faces are loaded as. */
  styles(family: string): string[] {
    return Object.keys(BUNDLED_FONTS)
      .filter((key) => key.startsWith(`${family}|`))
      .map((key) => key.slice(family.length + 1))
  }

  /**
   * Reads a bundled font. Concurrent loads of one face share a request, so they get the same
   * buffer; it is forgotten once settled, so a failed request can be retried.
   */
  fetch(url: string): Promise<ArrayBuffer | null> {
    const pending = this.requests.get(url)
    if (pending) return pending
    const request = this.read(url).finally(() => this.requests.delete(url))
    this.requests.set(url, request)
    return request
  }

  private async read(url: string): Promise<ArrayBuffer | null> {
    const file = url.replace(/^\//, '')
    const located = this.locate(file)
    if (IS_BROWSER) {
      // A font is a real download, so it gets a transfer's time before it counts as failed.
      const response = await fetch(located, { signal: AbortSignal.timeout(DEADLINE_MS.transfer) })
      // A missing file answers with an error or fallback page, which must not be read as a font.
      if (!servesRuntimeAsset(response)) {
        void response.body?.cancel()
        throw new Error(
          unservedRuntimeAssetMessage(file, located, response, 'fontManager.setBundledFontLocator')
        )
      }
      return response.arrayBuffer()
    }
    const { readFile } = await import(/* @vite-ignore */ 'node:fs/promises')
    const buf = await readFile(new URL(located))
    return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)
  }
}
