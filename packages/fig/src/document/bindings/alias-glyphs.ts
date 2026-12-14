import type { DerivedTextGlyph, SceneGraph, SceneNode } from '@open-pencil/scene-graph'

// A FIG archive interns outline blobs. Different letters can share an outline, so check the
// character → outline direction only, in the exact face and shaping features of the label.
type Alphabet = Map<string, DerivedTextGlyph | null>

function faceKey(node: SceneNode): string {
  return JSON.stringify([
    node.fontFamily,
    node.fontStyle,
    node.fontWeight,
    node.italic,
    node.fontSize,
    node.opticalSizeFromFontSize,
    node.fontFeatures
  ])
}

function plainGlyphs(node: SceneNode, text: string): DerivedTextGlyph[] | undefined {
  const glyphs = node.derivedTextGlyphs
  if (
    !glyphs?.length ||
    glyphs.length !== text.length ||
    node.textCase !== 'ORIGINAL' ||
    node.styleRuns.length ||
    node.fontVariations.length ||
    node.textPathData ||
    node.textTruncation !== 'DISABLED' ||
    node.textDirection === 'RTL' ||
    node.letterSpacing.value !== 0 ||
    /[\p{M}\p{C}]/u.test(text)
  )
    return undefined
  const plain = glyphs.every(
    (glyph, index) =>
      glyph.firstCharacter === index &&
      glyph.fontSize === node.fontSize &&
      (glyph.rotation ?? 0) === 0 &&
      (glyph.scaleX ?? 1) === 1 &&
      (glyph.scaleY ?? 1) === 1 &&
      !glyph.emojiCodePoints &&
      glyph.commandsBlob.length > 0 &&
      Number.isFinite(glyph.advance) &&
      Number.isFinite(glyph.x) &&
      Number.isFinite(glyph.y)
  )
  return plain ? glyphs : undefined
}

function agrees(a: DerivedTextGlyph, b: DerivedTextGlyph): boolean {
  return a.commandsBlob === b.commandsBlob && a.advance === b.advance
}

/** Only independent literal layers can vouch for a character. A contradiction is permanent. */
function literalOutlines(nodes: readonly SceneNode[]): Map<string, Alphabet> {
  const faces = new Map<string, Alphabet>()
  for (const node of nodes) {
    if (
      node.type !== 'TEXT' ||
      node.componentId ||
      node.boundVariables.text ||
      node.componentPropertyReferences.some((ref) => ref.field === 'TEXT')
    )
      continue
    const glyphs = plainGlyphs(node, node.text)
    if (!glyphs) continue
    const key = faceKey(node)
    const alphabet = faces.get(key) ?? new Map<string, DerivedTextGlyph | null>()
    faces.set(key, alphabet)
    for (const [index, glyph] of glyphs.entries()) {
      const character = node.text[index]
      const previous = alphabet.get(character)
      if (previous === undefined) alphabet.set(character, glyph)
      else if (previous && !agrees(previous, glyph)) alphabet.set(character, null)
    }
  }
  return faces
}

/**
 * A component can save an empty literal and the layout for its resolved string variable. Keep
 * the placement's own geometry only if every glyph is accounted for. The lookup is local to this
 * import pass, never supplies replacement glyphs, and is not consulted on edits or mode changes.
 */
export function savedAliasLayout(graph: SceneGraph, nodes: readonly SceneNode[]) {
  let faces: Map<string, Alphabet> | undefined
  return (node: SceneNode, text: string): boolean => {
    const layout = node.derivedLayout
    if (
      node.text !== '' ||
      !node.componentId ||
      !node.parentId ||
      !layout ||
      layout.width !== node.width ||
      layout.height !== node.height
    )
      return false
    const refs = node.componentPropertyReferences.filter((ref) => ref.field === 'TEXT')
    const owner = graph.getNode(node.parentId)
    if (refs.length !== 1 || owner?.type !== 'INSTANCE') return false
    const id = refs[0].propertyId
    if (!Object.hasOwn(owner.componentPropertyTextAliases, id)) return false
    const alias = owner.componentPropertyTextAliases[id]
    if (
      alias.fallback !== 'literal' ||
      alias.variableId !== node.boundVariables.text ||
      owner.componentPropertyAssignments[id] !== ''
    )
      return false
    const glyphs = plainGlyphs(node, text)
    if (!glyphs) return false
    faces ??= literalOutlines(nodes)
    const alphabet = faces.get(faceKey(node))
    return glyphs.every((glyph, index) => {
      const saved = alphabet?.get(text[index])
      return !!saved && agrees(glyph, saved)
    })
  }
}
