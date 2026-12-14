import { ok } from 'node:assert/strict'

import { decodeVectorNetworkBlob } from '@open-pencil/fig/node-change'
import { transformGeometryBlob } from '@open-pencil/scene-graph/copy'
import { GeometryCommand, readGeometryBlob } from '@open-pencil/scene-graph/geometry'

function glyphOutline(bytes) {
  const outline = bytes[0] === GeometryCommand.CLOSE ? bytes.subarray(1) : bytes
  const contour = { consumed: 0, open: false }
  readGeometryBlob(outline, (cmd, coords, offset) => {
    ok(
      coords.every(Number.isFinite) && contour.open === (cmd !== GeometryCommand.MOVE),
      'invalid glyph contour'
    )
    contour.open = cmd !== GeometryCommand.CLOSE
    contour.consumed = offset + coords.length * 4
  })
  ok(!contour.open && contour.consumed === outline.length, 'unsupported glyph outline')
  return outline
}

export function projectGeometry(blobs) {
  const used = new Set()
  const glyphs = new Map()
  const output = blobs.map((bytes) => ({ bytes }))
  function blob(index) {
    ok(
      Number.isInteger(index) && index >= 0 && blobs[index] instanceof Uint8Array,
      'absent blob ' + index
    )
    used.add(index)
    return index
  }
  function glyph(i) {
    const known = glyphs.get(i)
    if (known !== undefined) return known
    const bytes = blobs[blob(i)]
    const outline = glyphOutline(bytes)
    const result = bytes.length
      ? output.push({
          bytes: outline.length ? transformGeometryBlob(outline, 1, 0, 0, -1) : new Uint8Array()
        }) - 1
      : i
    glyphs.set(i, result)
    return result
  }
  function splitRegionFills(vector, limit) {
    const paints = []
    const vertices = []
    const seen = new Set()
    for (const { styleID, fillPaints, ...rest } of vector.styleOverrideTable) {
      ok(styleID > 0 && !seen.has(styleID), 'conflicting region style')
      seen.add(styleID)
      if (fillPaints) {
        // Query the FIG network for one style without converting its paint through graph colors.
        const { regions } = decodeVectorNetworkBlob(blobs[vector.vectorNetworkBlob], [
          { styleID, fillPaints: [] }
        ])
        const start = paints.length
        for (const [regionId, region] of regions.entries())
          if (region.fills) paints.push({ regionId, paints: fillPaints })
        if (paints.length === start) limit('unused-region-fill')
      }
      if (Object.keys(rest).length) vertices.push({ styleID, ...rest })
    }
    return { paints: paints.sort((a, b) => a.regionId - b.regionId), vertices }
  }
  return {
    output,
    blob,
    glyph,
    splitRegionFills,
    stats: () => ({
      source: blobs.length,
      used: used.size,
      glyphs: glyphs.size,
      target: output.length
    })
  }
}
