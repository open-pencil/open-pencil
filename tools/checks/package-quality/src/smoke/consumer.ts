import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { inspectTarball } from '@open-pencil/package-artifacts-tools/tarball'

import { measurePhase } from '../timing'
import { installPackedPackages, installsHere } from './install'
import { verifyPackageBinaries, verifyPublicImports, verifyRuntimeScenarios } from './runtime'
import { runtimeScenarios } from './scenarios'
import { verifyTypeConsumer } from './type-consumer'

/** Where a platform package of `@open-pencil/cli` ships its compiled program. */
const COMPILED_PROGRAMS = ['package/dist/openpencil', 'package/dist/openpencil.exe']

/** Verify an entire OpenPencil artifact set, without rebuilding or modifying its archives. */
export async function verifyArtifactConsumers(root: string, tarballs: string[]): Promise<void> {
  if (tarballs.length === 0) throw new Error('Cannot verify an empty artifact set')
  const inspections = await Promise.all(tarballs.map(inspectTarball))
  const diagnostics = inspections.flatMap(({ diagnostics }) => diagnostics)
  if (diagnostics.length > 0) {
    throw new Error(
      diagnostics
        .map(({ packageName, field, message }) => `${packageName}: ${field} ${message}`)
        .join('\n')
    )
  }
  // npm refuses a package for another system outright, and installs only the matching ones of
  // `@open-pencil/cli`'s programs, so the consumer gets what an install on this system gets.
  const installable = tarballs.filter((_, index) => installsHere(inspections[index].manifest))
  // Where one of them holds this system's program, the CLI must run it, not its JavaScript.
  const compiled = inspections.some(
    ({ manifest, entries }) =>
      installsHere(manifest) && COMPILED_PROGRAMS.some((file) => entries.has(file))
  )
  const consumer = await mkdtemp(join(tmpdir(), 'open-pencil-artifact-consumer-'))
  try {
    await measurePhase('consumer install', () => installPackedPackages(consumer, installable))
    await measurePhase('public imports', () =>
      verifyPublicImports(
        inspections.map(({ manifest }) => manifest),
        consumer
      )
    )
    await measurePhase('runtime scenarios', () =>
      verifyRuntimeScenarios(runtimeScenarios, consumer)
    )
    await measurePhase('consumer types', () => verifyTypeConsumer(root, consumer))
    await measurePhase('package binaries', () =>
      verifyPackageBinaries(
        inspections.map(({ manifest }) => manifest),
        consumer,
        undefined,
        compiled ? { openpencil: { OPENPENCIL_CLI: 'compiled' } } : {}
      )
    )
  } finally {
    await rm(consumer, { recursive: true, force: true })
  }
}
