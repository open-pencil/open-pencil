export interface DiffOptions {
  cwd: string
  base: string
  path: string
}

function git(cwd: string, args: string[], allowed: number[] = [0]): string {
  const proc = Bun.spawnSync(['git', ...args], { cwd, stdout: 'pipe', stderr: 'pipe' })
  if (proc.exitCode === null || !allowed.includes(proc.exitCode)) {
    throw new Error(`git ${args.join(' ')} failed: ${proc.stderr.toString()}`)
  }
  return proc.stdout.toString()
}

/**
 * The working tree's changes under `path` since `base`, as one unified diff.
 * Untracked files are included as additions, so code not yet staged is
 * mutated too; `git diff` alone leaves it out.
 */
export function changesSince({ cwd, base, path }: DiffOptions): string {
  // Outside a repository, or one git distrusts, `git diff` falls back to comparing files.
  git(cwd, ['rev-parse', '--verify', '--quiet', `${base}^{commit}`])
  const tracked = git(cwd, ['diff', base, '--', path])
  const untracked = git(cwd, ['ls-files', '--others', '--exclude-standard', '-z', '--', path])
    .split('\0')
    .filter((file) => file.length > 0)
  // `git diff --no-index` exits 1 when the files differ, which they always do here.
  const added = untracked.map((file) =>
    git(cwd, ['diff', '--no-index', '--', '/dev/null', file], [0, 1])
  )
  return [tracked, ...added].join('')
}
