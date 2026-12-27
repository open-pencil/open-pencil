import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { changesSince } from '../src/diff'

let repo = ''

function git(...args: string[]): void {
  const proc = Bun.spawnSync(['git', ...args], { cwd: repo, stdout: 'pipe', stderr: 'pipe' })
  if (!proc.success) throw new Error(proc.stderr.toString())
}

beforeEach(() => {
  repo = mkdtempSync(join(tmpdir(), 'rust-mutants-test-'))
  git('init', '-q')
  git('config', 'user.email', 'test@example.com')
  git('config', 'user.name', 'Test')
  mkdirSync(join(repo, 'crate/src'), { recursive: true })
  writeFileSync(join(repo, 'crate/src/lib.rs'), 'fn a() {}\n')
  writeFileSync(join(repo, 'other.rs'), 'fn b() {}\n')
  git('add', '.')
  git('commit', '-q', '-m', 'base')
})

afterEach(() => rmSync(repo, { recursive: true, force: true }))

describe('changesSince', () => {
  test('includes tracked edits and untracked files under the path', () => {
    writeFileSync(join(repo, 'crate/src/lib.rs'), 'fn a() { 1; }\n')
    writeFileSync(join(repo, 'crate/src/new.rs'), 'fn c() {}\n')
    writeFileSync(join(repo, 'other.rs'), 'fn b() { 2; }\n')

    const diff = changesSince({ cwd: repo, base: 'HEAD', path: 'crate' })

    expect(diff).toContain('+++ b/crate/src/lib.rs')
    expect(diff).toContain('+++ b/crate/src/new.rs')
    expect(diff).toContain('+fn c() {}')
    expect(diff).not.toContain('other.rs')
  })

  test('skips ignored files', () => {
    writeFileSync(join(repo, '.gitignore'), 'crate/target/\n')
    mkdirSync(join(repo, 'crate/target'))
    writeFileSync(join(repo, 'crate/target/out.rs'), 'fn d() {}\n')

    expect(changesSince({ cwd: repo, base: 'HEAD', path: 'crate' })).toBe('')
  })

  test('fails on a base that is not a commit', () => {
    expect(() => changesSince({ cwd: repo, base: 'HEAD^1', path: 'crate' })).toThrow('rev-parse')
  })
})
