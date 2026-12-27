import {
  faceStyleKey,
  parseFontStyle,
  type FontFaceStyle
} from '@open-pencil/scene-graph/font-style'

import { fontManager } from '#core/text/font/manager'
import { fontFaceName } from '#core/text/font/variation'
import { sfntFont } from '#core/text/font/woff2'

/** A font file a document carries, by the name its text gives the face and where the file is. */
export interface EmbeddedFont {
  name: string
  url: string
}

/**
 * Registers the fonts a document carries, such as a `.pen` document's bundled fonts or a `.sketch`
 * file's embedded ones, each under the family and style its file names itself with, and returns
 * those names by the `name` the document's text uses for it. Documents name a file's face their own
 * way, such as pen.dev's `Geist-SemiBold` or Sketch's PostScript names, which no font list knows;
 * the text then reads as Geist SemiBold, as Figma and the font manager name it. A font whose file
 * cannot be read keeps its name, and its text is substituted as a missing font is.
 */
export async function registerEmbeddedFonts(
  fonts: readonly EmbeddedFont[],
  read: (url: string) => Promise<Uint8Array | null>
): Promise<Map<string, FontFaceStyle>> {
  const faces = new Map<string, FontFaceStyle>()
  await Promise.all(
    fonts.map(async ({ name, url }) => {
      const bytes = await read(url)
      if (!bytes) return
      try {
        const data = await sfntFont(bytes.slice().buffer)
        const face = fontFaceName(data)
        if (!face) return
        // Under the key drawing asks for, which spells `Italic` as `Regular Italic`; the text
        // keeps the file's own style name, which exports carry.
        const { weight, italic } = parseFontStyle(face.style)
        const key = faceStyleKey({ fontWeight: weight, italic, fontStyle: face.style })
        await fontManager.markLoaded(face.family, key, data)
        faces.set(name, { ...face, weight, italic })
      } catch (error) {
        // Its text stays in the font it names, substituted as a missing font is.
        console.warn(`Embedded font "${name}" could not be read:`, error)
      }
    })
  )
  return faces
}
