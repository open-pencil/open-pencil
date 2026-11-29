import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { resolveWorkspaceRoot } from '@open-pencil/package-artifacts-tools'

import { changesSince } from './diff'

const CRATE = 'desktop'

const root = await resolveWorkspaceRoot(process.cwd())
const base = process.env.MUTANTS_BASE ?? 'origin/master'
const dir = mkdtempSync(join(tmpdir(), 'rust-mutants-'))
const diff = join(dir, `${CRATE}.diff`)

try {
  writeFileSync(diff, changesSince({ cwd: root, base, path: CRATE }))
  const proc = Bun.spawnSync(
    [
      'cargo',
      'mutants',
      '--manifest-path',
      join(CRATE, 'Cargo.toml'),
      '--in-place',
      '--in-diff',
      diff,
      '--output',
      dir,
      ...process.argv.slice(2)
    ],
    { cwd: root, stdout: 'inherit', stderr: 'inherit' }
  )
  process.exitCode = proc.exitCode
} finally {
  rmSync(dir, { recursive: true, force: true })
}
