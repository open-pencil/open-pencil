import { execFile } from 'node:child_process'
import { appendFile, readFile } from 'node:fs/promises'
import { promisify } from 'node:util'

import { defineCommand } from 'citty'

import { ok } from '#cli/format'

const run = promisify(execFile)
const ATTRIBUTES = '*.fig diff=openpencil merge=openpencil'

export default defineCommand({
  meta: {
    description: 'Make Git diff and merge .fig files with this CLI in the current repository'
  },
  args: {
    command: {
      type: 'string',
      description: 'How Git starts the CLI',
      default: 'openpencil'
    }
  },
  async run({ args }) {
    const config = (key: string, value: string) => run('git', ['config', key, value])
    await config('diff.openpencil.textconv', `${args.command} git textconv`)
    await config('diff.openpencil.cachetextconv', 'true')
    await config('merge.openpencil.name', 'OpenPencil layer merge')
    await config('merge.openpencil.driver', `${args.command} git merge %O %A %B %P`)
    const { stdout } = await run('git', ['rev-parse', '--show-toplevel'])
    const attributes = `${stdout.trim()}/.gitattributes`
    const current = await readFile(attributes, 'utf8').catch(() => '')
    if (!current.split('\n').includes(ATTRIBUTES)) {
      await appendFile(
        attributes,
        `${current && !current.endsWith('\n') ? '\n' : ''}${ATTRIBUTES}\n`
      )
    }
    console.log(ok('Git diffs and merges .fig files with OpenPencil here'))
  }
})
