import { expect, test } from 'bun:test'

import { rustInputs } from '#ci/rust-inputs'

import { resolveWorkspaceRoot } from '@open-pencil/package-artifacts-tools'

test('Rust inputs follow the Cargo workspace and the packages that build its crates', async () => {
  const inputs = await rustInputs(await resolveWorkspaceRoot(import.meta.dir))
  expect(inputs).toContain('desktop/')
  expect(inputs).toContain('packages/fig/crate/')
  // A package that builds a crate holds its Rust scripts, its deny.toml, and its build scripts.
  expect(inputs).toContain('packages/fig/package.json')
  expect(inputs).toContain('packages/scene-graph/scripts/')
  expect(inputs).toContain('Cargo.lock')
  expect(inputs).not.toContain('packages/fig/src/')
  expect(inputs).not.toContain('bun.lock')
})
