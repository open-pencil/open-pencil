import { sha1 } from '@noble/hashes/legacy.js'
import { bytesToHex } from '@noble/hashes/utils.js'
import * as v from 'valibot'
import type * as Y from 'yjs'

import type { DerivedTextGlyph } from '@open-pencil/scene-graph'

/**
 * The glyph outlines a room's text draws, by key. Text a file shaped keeps every glyph's outline,
 * and one font's letters recur across a document's texts: a few hundred outlines make up tens of
 * thousands of glyphs, so each is stored once and a glyph names it by `outline`.
 */
export function glyphOutlines(ydoc: Y.Doc): Y.Map<Uint8Array> {
  return ydoc.getMap<Uint8Array>('glyphs')
}

/** How a glyph names its outline in the room's shared outlines. */
const OUTLINE_FIELD = 'outline'
/** Twenty hex digits of the outline's SHA-1: 80 bits, past any document's count of outlines. */
const KEY_LENGTH = 20

const keys = new WeakMap<Uint8Array, string>()

function outlineKey(commands: Uint8Array): string {
  let key = keys.get(commands)
  if (key === undefined) {
    key = bytesToHex(sha1(commands)).slice(0, KEY_LENGTH)
    keys.set(commands, key)
  }
  return key
}

/**
 * A text's glyphs as the room holds them: each outline written to the room's shared outlines,
 * once, and the glyph naming it there. Call inside the transaction that writes the layer.
 */
export function writeGlyphs(
  outlines: Y.Map<Uint8Array>,
  glyphs: readonly DerivedTextGlyph[]
): Record<string, unknown>[] {
  return glyphs.map(({ commandsBlob, ...glyph }) => {
    const key = outlineKey(commandsBlob)
    if (!outlines.has(key)) outlines.set(key, commandsBlob)
    return { ...glyph, [OUTLINE_FIELD]: key }
  })
}

/** A glyph as a room holds it: its outline inline, as one written outside a room is, or named. */
const roomGlyphSchema = v.object({
  firstCharacter: v.optional(v.number()),
  commandsBlob: v.optional(v.instance(Uint8Array)),
  [OUTLINE_FIELD]: v.optional(v.string()),
  x: v.number(),
  y: v.number(),
  fontSize: v.number(),
  rotation: v.optional(v.number()),
  advance: v.optional(v.number()),
  scaleX: v.optional(v.number()),
  scaleY: v.optional(v.number()),
  emojiCodePoints: v.optional(v.array(v.number())),
  emojiImageSet: v.optional(v.literal('NOTO'))
})

/**
 * The glyphs a room's layer holds, each with its outline's bytes: its own, or the room's shared
 * outline it names. An outline the room lacks, or holds as anything but bytes, draws nothing; a
 * glyph that is no glyph is left out.
 */
export function readGlyphs(
  outlines: Y.Map<Uint8Array> | undefined,
  glyphs: readonly unknown[]
): DerivedTextGlyph[] {
  return glyphs.flatMap((value): DerivedTextGlyph[] => {
    const parsed = v.safeParse(roomGlyphSchema, value)
    if (!parsed.success) return []
    const { [OUTLINE_FIELD]: key, commandsBlob, ...glyph } = parsed.output
    // A peer's value is whatever it wrote: only bytes are an outline.
    const shared: unknown = key === undefined ? undefined : outlines?.get(key)
    const outline = shared instanceof Uint8Array ? new Uint8Array(shared) : new Uint8Array()
    return [{ ...glyph, commandsBlob: commandsBlob ?? outline }]
  })
}
