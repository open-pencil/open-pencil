import { isEqual } from 'es-toolkit'

import type { SceneGraph, SceneNode as N } from '@open-pencil/scene-graph'

import { list, record, type PixsoLayer as L } from './wire'

type Glyph = NonNullable<N['derivedTextGlyphs']>[number]
const face = (n: N) =>
  JSON.stringify([
    n.fontFamily,
    n.fontStyle,
    n.fontWeight,
    n.italic,
    n.fontSize,
    n.opticalSizeFromFontSize,
    n.fontFeatures
  ])
function plain(n: N): n is N & { derivedTextGlyphs: Glyph[] } {
  return (
    n.derivedTextGlyphs?.length === n.text.length &&
    n.text.length > 0 &&
    n.textCase === 'ORIGINAL' &&
    !n.styleRuns.length &&
    !n.fontVariations.length &&
    !n.textPathData &&
    n.textTruncation === 'DISABLED' &&
    n.textDirection !== 'RTL' &&
    !n.letterSpacing.value &&
    !/[\p{M}\p{C}]/u.test(n.text) &&
    n.derivedTextGlyphs.every(
      (x, j) =>
        x.firstCharacter === j &&
        x.fontSize === n.fontSize &&
        !(x.rotation ?? 0) &&
        (x.scaleX ?? 1) === 1 &&
        (x.scaleY ?? 1) === 1 &&
        !x.emojiCodePoints &&
        x.commandsBlob.length > 0 &&
        Number.isFinite(x.advance) &&
        Number.isFinite(x.x) &&
        Number.isFinite(x.y)
    )
  )
}
const same = (a: Glyph, b: Glyph) =>
  isEqual(a.commandsBlob, b.commandsBlob) &&
  Math.fround(a.advance ?? Number.NaN) === Math.fround(b.advance ?? Number.NaN)
// A blank alias fallback cannot itself vouch for the cached characters. Require
// separate literal text outside every possible promotion. Do not copy any glyph.
export function tokenWitnesses(
  graph: SceneGraph,
  nodeIds: ReadonlyMap<string, string>,
  layers: ReadonlyMap<string, L>,
  excluded: Set<string>
) {
  const index = new Map<string, Map<string, Glyph | null>>()
  let ready = false
  function prepare() {
    for (const layer of layers.values())
      if (
        list(layer.raw.componentPropAssignment).some(
          (a) => record(record(a)?.varValue)?.dataType === 'ALIAS'
        )
      ) {
        const id = nodeIds.get(layer.id)
        if (id) excluded.add(id)
      }
    for (const n of graph.getAllNodes()) {
      if (
        n.type !== 'TEXT' ||
        n.componentId ||
        n.boundVariables.text ||
        n.componentPropertyReferences.length ||
        !plain(n)
      )
        continue
      let parent = n.parentId
      while (parent && !excluded.has(parent)) parent = graph.getNode(parent)?.parentId ?? null
      if (parent) continue
      const k = face(n),
        alphabet = index.get(k) ?? new Map<string, Glyph | null>()
      index.set(k, alphabet)
      for (const [j, g] of n.derivedTextGlyphs.entries()) {
        const c = n.text[j],
          previous = alphabet.get(c)
        if (previous === undefined) alphabet.set(c, g)
        else if (previous && !same(previous, g)) alphabet.set(c, null)
      }
    }
    ready = true
  }
  return (n: N) => {
    if (!plain(n)) return false
    if (!ready) prepare()
    const alphabet = index.get(face(n))
    return n.derivedTextGlyphs.every((g, i) => {
      const a = alphabet?.get(n.text[i])
      return !!a && same(a, g)
    })
  }
}
