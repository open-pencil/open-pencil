import { defineCommand } from 'citty'

import merge from './merge'
import setup from './setup'
import textconv from './textconv'

export default defineCommand({
  meta: { description: 'Diff and merge documents in Git' },
  subCommands: { setup, textconv, merge }
})
