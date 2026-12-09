#!/usr/bin/env node
import { defineCommand, runMain, showUsage } from 'citty'

import admin from './commands/admin'
import cleanup from './commands/cleanup'
import entitlements from './commands/entitlements/command'
import migrate from './commands/migrate'
import quotaReconcile from './commands/quota-reconcile'
import serve, { SERVE_ENVIRONMENT } from './commands/serve'

/**
 * `openpencil-cloud`, which serves Cloud by default and runs the operator commands against the
 * deployment's database, so the npm package and the image need no repository checkout.
 */
const main = defineCommand({
  meta: {
    name: 'openpencil-cloud',
    description: 'Run OpenPencil Cloud, or an operator command against its database'
  },
  default: 'serve',
  subCommands: {
    serve,
    migrate,
    cleanup,
    'quota:reconcile': quotaReconcile,
    entitlements,
    admin
  }
})

await runMain(main, {
  async showUsage(command, parent) {
    await showUsage(command, parent)
    if (command === main || command === serve) console.log(`${SERVE_ENVIRONMENT}\n`)
  }
})
