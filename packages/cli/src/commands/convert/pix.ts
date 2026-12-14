import { mkdir, readFile } from 'node:fs/promises'
import { dirname, extname } from 'node:path'

import { computeLayout } from '@open-pencil/core/layout'
import { writeFileAtomic } from '@open-pencil/core/node/fs'
import { convertFigToPixso } from '@open-pencil/pixso/forward'
import { readPixsoScene, type PixsoImportDiagnostic } from '@open-pencil/pixso/scene'

import { requireFile } from '#cli/app/client'
import { ok, warn } from '#cli/format'
import { cliIO } from '#cli/headless'

const knownLosses = new Set([
  'affine-scale-or-skew',
  'auto-layout',
  'component-properties',
  'effect-blend-mode',
  'effect-not-applied',
  'instance-cache-fields-not-applied',
  'instance-dynamic-property',
  'instance-materialized-as-frame',
  'instance-override-fields-not-applied',
  'instance-unmatched-path',
  'instance-unresolved-property',
  'paint-binding-local-value',
  'paint-blend-mode',
  'prototype-interactions',
  'style-local-value',
  'text-glyph-authored-fallback',
  'text-glyphs-incomplete',
  'text-glyphs-missing-ink',
  'text-glyphs-stale',
  'text-glyphs-unsupported-layout',
  'text-glyphs-unverified',
  'unresolved-text-style-range',
  'unsupported-path-blob',
  'variable-bindings'
])

// A successful proof reports a notice, not a fidelity loss.
function isNotice(kind: string) {
  return (
    kind.startsWith('instance-linked-') ||
    kind === 'instance-parametric-circle' ||
    kind === 'text-glyphs-implicit-original' ||
    kind.startsWith('dual-label-swatch:')
  )
}

export function pixLosses(diagnostics: readonly PixsoImportDiagnostic[], allowPartial: boolean) {
  const losses = diagnostics.filter(({ kind }) => !isNotice(kind))
  for (const { kind } of losses) {
    if (!knownLosses.has(kind) && !kind.startsWith('layer:') && !kind.startsWith('instance-layer:'))
      throw new Error(`Cannot convert PIX: ${kind}. No output was written.`)
  }
  if (!allowPartial && losses.length > 0) {
    const kinds = losses
      .slice(0, 5)
      .map(({ kind }) => kind)
      .join(', ')
    throw new Error(
      `PIX conversion would lose data (${kinds}). Use --allow-partial to permit known limitations.`
    )
  }
  return losses.map(({ kind, count }) => `${kind}: ${count}`)
}

async function figToPix(file: string, schemaPath: string, allowPartial: boolean) {
  const { pix, audit } = await convertFigToPixso(await readFile(file), await readFile(schemaPath), {
    diagnostic: allowPartial,
    computeLayout
  })
  const cachePaths = audit.paths.unresolved.cache
  return {
    data: pix,
    losses: [
      ...(cachePaths === 0 ? [] : [`Unresolved derived cache paths: ${cachePaths}`]),
      ...Object.entries(audit.projection.limitations).map(([kind, count]) => `${kind}: ${count}`)
    ]
  }
}

async function pixToFig(file: string, allowPartial: boolean) {
  const { graph, diagnostics } = await readPixsoScene(await readFile(file), {
    recovery: {
      hugLabels: true,
      slots: true,
      plainRectangles: true,
      plainLabels: true,
      naturalWidthLabels: true,
      duplicateVectorCache: true,
      unitVectorWidth: true,
      vectorPaintOverrides: true,
      dualLabelSwatch: true,
      plainHugLabels: true,
      headingDivider: true
    }
  })
  const losses = pixLosses(diagnostics, allowPartial)
  return { data: (await cliIO.writeDocument('fig', graph)).data, losses }
}

export async function convertPix(
  input: string,
  output: string,
  format: string,
  schema: string | undefined,
  allowPartial: boolean
) {
  const from = extname(input).toLowerCase()
  if (format === 'pix' && (from !== '.fig' || !schema))
    throw new Error('FIG → PIX requires a .fig input and --pix-schema.')
  if (from === '.pix' && (format !== 'fig' || schema))
    throw new Error('PIX input can only be converted to .fig, without --pix-schema.')
  const file = requireFile(input)
  const result =
    format === 'pix' && schema
      ? await figToPix(file, schema, allowPartial)
      : await pixToFig(file, allowPartial)
  await mkdir(dirname(output), { recursive: true })
  await writeFileAtomic(output, result.data)
  for (const loss of result.losses) console.error(warn(loss))
  console.log(ok(`Converted ${file} → ${output}`))
}
