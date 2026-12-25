import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'

import { defineCommand } from 'citty'

import type { DesignTokensResult } from '@open-pencil/core/tools'

import { fmtList } from '#cli/format'
import { loadToolResult } from '#cli/tool-data'

import { variableCommandArgs, variableFilters } from './variables'

export default defineCommand({
  meta: {
    name: 'tokens',
    description:
      'Print design variables as a stylesheet of CSS custom properties, a Tailwind v4 theme, or a DESIGN.md, or write them as W3C design token files'
  },
  args: {
    ...variableCommandArgs,
    format: {
      type: 'string',
      description:
        'css (:root and mode scopes), tailwind (@theme, mode scopes and variants), design-md (a DESIGN.md of default-mode tokens and text styles), or dtcg (W3C design token files: one per collection mode, styles, and a resolver; needs --out)',
      default: 'css'
    },
    out: {
      type: 'string',
      alias: 'o',
      description: 'Folder to write dtcg token files into'
    }
  },
  async run({ args }) {
    // Token files and DESIGN.md carry no collection or type filter, and hold text styles too.
    const whole = args.format === 'dtcg' || args.format === 'design-md'
    const data = await loadToolResult<DesignTokensResult>(
      args.file,
      'export_design_tokens',
      whole ? { format: args.format } : { format: args.format, ...variableFilters(args) },
      args,
      whole ? 'all' : 'none'
    )

    if (args.json) {
      console.log(JSON.stringify(data, null, 2))
      return
    }

    if ('files' in data) {
      if (!args.out) throw new Error('The dtcg format writes several files: pass --out <folder>.')
      for (const file of data.files) {
        const path = join(args.out, file.path)
        await mkdir(dirname(path), { recursive: true })
        await writeFile(path, `${JSON.stringify(file.content, null, 2)}\n`)
      }
      console.error(`Wrote ${data.files.length} files to ${args.out}`)
    } else if (data.tokenCount === 0 && args.format !== 'design-md') {
      console.error('No variables found.')
      return
    } else {
      // A DESIGN.md of no tokens is still a DESIGN.md: its front matter and title.
      // The stylesheet goes to stdout so it can be redirected; what was left out goes to stderr.
      process.stdout.write(data.output)
    }
    if (data.issues.length > 0) {
      console.error(
        fmtList(
          data.issues.map((issue) => ({ header: issue })),
          { compact: true }
        )
      )
    }
  }
})
