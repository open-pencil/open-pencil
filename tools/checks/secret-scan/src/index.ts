import { hasErrorCode } from '@open-pencil/std/errors'

import { runSecretScan, type ScanCommand, type ScanOutcome } from './scan'

function spawn({ command, args }: ScanCommand): ScanOutcome | null {
  try {
    const proc = Bun.spawnSync([command, ...args], { stdout: 'inherit', stderr: 'inherit' })
    // A scan a signal ended has no exit code, and fails.
    return { exitCode: proc.exitCode ?? 1, success: proc.success }
  } catch (error) {
    if (hasErrorCode(error, 'ENOENT')) return null
    throw error
  }
}

const outcome = runSecretScan(spawn)
if (!outcome.success) {
  console.error('Secret scan failed.')
  process.exit(outcome.exitCode || 1)
}
console.log('Secret scan passed.')
