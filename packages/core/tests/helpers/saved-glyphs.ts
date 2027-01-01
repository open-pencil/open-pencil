import { rectBlob, rect } from '@open-pencil/test-support/geometry'

/** Saved glyphs as Figma saves them, one per character with its advance, 8px apart from x 2. */
export function savedGlyphs(text: string) {
  return Array.from(text, (_, index) => ({
    commandsBlob: rectBlob(rect(0, 0, 1, 1)),
    x: 2 + index * 8,
    y: 12,
    fontSize: 10,
    firstCharacter: index,
    advance: 8
  }))
}
