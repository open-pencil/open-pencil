#!/usr/bin/env node
// Runs the compiled program npm installed for this system, or the JavaScript build where there is
// none, where it cannot start, or with OPENPENCIL_CLI=js (`program.js`).
import { spawnSync } from 'node:child_process'

import { installedPrograms } from './program.js'

for (const program of installedPrograms()) {
  const run = spawnSync(program, process.argv.slice(2), { stdio: 'inherit' })
  // A program that cannot start, such as one built for the other C library, leaves the next one.
  if (run.error) continue
  if (run.signal) process.kill(process.pid, run.signal)
  process.exit(run.status ?? 1)
}
await import('../dist/index.mjs')
