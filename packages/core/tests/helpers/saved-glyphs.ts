/** A saved glyph outline: move to the first point, lines through the rest, in em units. */
export function outlineCommandsBlob(points: readonly (readonly [number, number])[]): Uint8Array {
  const blob = new Uint8Array(points.length * 9 + 1)
  const view = new DataView(blob.buffer)
  for (const [index, [x, y]] of points.entries()) {
    blob[index * 9] = index === 0 ? 1 : 2
    view.setFloat32(index * 9 + 1, x, true)
    view.setFloat32(index * 9 + 5, y, true)
  }
  return blob
}

/** A unit square saved glyph outline. */
export function squareCommandsBlob(): Uint8Array {
  return outlineCommandsBlob([
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1]
  ])
}

/** Saved glyphs as Figma saves them, one per character with its advance, 8px apart from x 2. */
export function savedGlyphs(text: string) {
  return Array.from(text, (_, index) => ({
    commandsBlob: squareCommandsBlob(),
    x: 2 + index * 8,
    y: 12,
    fontSize: 10,
    firstCharacter: index,
    advance: 8
  }))
}
