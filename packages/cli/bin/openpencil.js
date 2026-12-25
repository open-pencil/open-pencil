#!/usr/bin/env node
// Runs the compiled program npm installed for this system, or the JavaScript build where there is
// none, where it cannot start, or with OPENPENCIL_CLI=js (`program.js`).
import { spawn } from 'node:child_process'

import { CLI_ENV, installedPrograms } from './program.js'

/** Signals the launcher passes on, so a caller that stops this process stops the program too. */
const FORWARDED_SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP']

/** How the program ended, or null when it could not start. */
function run(program) {
  return new Promise((resolve) => {
    const child = spawn(program, process.argv.slice(2), { stdio: 'inherit' })
    const forward = (signal) => child.kill(signal)
    for (const signal of FORWARDED_SIGNALS) process.on(signal, forward)
    const settle = (result) => {
      for (const signal of FORWARDED_SIGNALS) process.off(signal, forward)
      resolve(result)
    }
    child.once('error', () => settle(null))
    child.once('exit', (code, signal) => settle({ code, signal }))
  })
}

for (const program of installedPrograms()) {
  const result = await run(program)
  // A program that cannot start, such as one built for the other C library, leaves the next one.
  if (result === null) continue
  if (result.signal) process.kill(process.pid, result.signal)
  process.exit(result.code ?? 1)
}
if (process.env[CLI_ENV] === 'compiled') {
  console.error(`${CLI_ENV}=compiled, but no compiled program for this system started`)
  process.exit(1)
}
await import('../dist/index.mjs')
