import { uniq } from 'es-toolkit/array'
import * as v from 'valibot'

import type { FigmaAPI } from '#core/figma-api'
import { graphOf } from '#core/figma-api/graph'
import { OpenPencilAPI } from '#core/openpencil-api'
import { fontManager } from '#core/text/font/manager'
import { documentFontStatus, type DocumentFontStatus } from '#core/text/font/status'
import { prepareGraphFonts } from '#core/text/prepare'
import { defineTool } from '#core/tools/schema'

/** Every page's fonts, loaded first, so a page never shown reports what it would draw with. */
async function allPagesFontStatus(figma: FigmaAPI): Promise<DocumentFontStatus> {
  const graph = graphOf(figma)
  const pageIds = graph.getPages().map((page) => page.id)
  const rootIds = pageIds.length > 0 ? pageIds : [graph.rootId]
  await prepareGraphFonts(graph, rootIds)
  return documentFontStatus(graph, rootIds, fontManager, figma.renderer?.editingTextId ?? null)
}

export const getFontStatus = defineTool({
  name: 'get_font_status',
  description:
    'Report whether fonts used on the current page are faithfully available. Returns requested ' +
    'faces, their loaded source, active substitutions, why an installed face could not be ' +
    'loaded, and affected nodes. A missing face whose texts all still draw from the glyph ' +
    'outlines saved in the file has status saved-glyphs: it looks as saved until an edit lays ' +
    'the text out again in substituteFamily.',
  execution: { kind: 'async', mutation: 'none' },
  exposure: { webmcp: false },
  input: v.strictObject({
    family: v.optional(v.pipe(v.string(), v.description('Filter by family name (substring)'))),
    scope: v.optional(
      v.pipe(
        v.picklist(['page', 'document']),
        v.description('page: the current page as drawn; document: every page, loading its fonts')
      ),
      'page'
    )
  }),
  inputExposure: { scope: { ai: false, webmcp: false } },
  execute: async (figma, { family, scope }) => {
    const status =
      scope === 'document'
        ? await allPagesFontStatus(figma)
        : new OpenPencilAPI(figma).getFontStatus()
    if (!family) return status
    const query = family.toLowerCase()
    const matches = (face: { family: string }) => face.family.toLowerCase().includes(query)
    const issues = status.issues.filter(matches)
    return { faithful: issues.length === 0, faces: status.faces.filter(matches), issues }
  }
})

export const listAvailableFonts = defineTool({
  name: 'list_available_fonts',
  description:
    'List font families the host can render: installed, bundled, and online families. ' +
    'Use this to discover what fonts are available to set on a text node — distinct from ' +
    'get_font_status, which reports the faces used on the page.',
  execution: { kind: 'async', mutation: 'none' },
  exposure: { webmcp: false },
  input: v.strictObject({
    family: v.optional(
      v.pipe(v.string(), v.description('Filter by family name (substring, case-insensitive)'))
    )
  }),
  execute: async (figma, args) => {
    const fonts = await figma.listAvailableFontsAsync()
    let families = uniq(fonts.map((font) => font.fontName.family))
    if (args.family) {
      const q = args.family.toLowerCase()
      families = families.filter((family) => family.toLowerCase().includes(q))
    }
    families.sort((a, b) => a.localeCompare(b, 'en'))
    return { count: families.length, fonts: families }
  }
})
