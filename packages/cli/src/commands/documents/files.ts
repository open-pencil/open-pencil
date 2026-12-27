import { resolve } from 'node:path'

import { defineCommand } from 'citty'

import { DOCUMENT_KINDS } from '@open-pencil/scene-graph'

import { runAppCommand } from '#cli/app/command'
import { appTargetOptions, appTargetRPCArgs } from '#cli/app/target'
import { ok, printError } from '#cli/format'

const json = { type: 'boolean', description: 'Output as JSON' } as const

// The app resolves paths against its own working directory, so send absolute ones.
function absolutePath(path: string | undefined): { path?: string } {
  return path ? { path: resolve(path) } : {}
}

export const open = defineCommand({
  meta: {
    name: 'open',
    description: 'Open a .fig, .jam, .deck, or .pen file in a new tab of the running app'
  },
  args: {
    file: { type: 'positional', description: 'Design file to open', required: true },
    json
  },
  run: ({ args }) =>
    runAppCommand('open_document', absolutePath(args.file), {
      json: args.json,
      message: () => ok(`Opened ${args.file}`)
    })
})

export const create = defineCommand({
  meta: {
    name: 'new',
    description: 'Create an empty design, board, or slide deck in a new tab of the running app'
  },
  args: {
    path: {
      type: 'string',
      description: 'Save the new document to this .fig path, .jam for a board, or .deck for slides'
    },
    kind: {
      type: 'enum',
      options: [...DOCUMENT_KINDS],
      description: 'Document kind; by default the kind --path saves as, or else a design'
    },
    json
  },
  run: ({ args }) =>
    runAppCommand(
      'create_document',
      { ...absolutePath(args.path), kind: args.kind },
      {
        json: args.json,
        message: () => ok('Created document')
      }
    )
})

export const save = defineCommand({
  meta: { name: 'save', description: 'Save a document open in the running app' },
  args: {
    path: {
      type: 'string',
      description:
        'Save to this path instead of the current one: .fig, .jam for a board, .deck for slides'
    },
    ...appTargetOptions,
    json
  },
  run: ({ args }) =>
    runAppCommand(
      'save_document',
      { ...appTargetRPCArgs(args), ...absolutePath(args.path) },
      {
        json: args.json,
        message: () => ok('Saved document')
      }
    )
})

export const close = defineCommand({
  meta: {
    name: 'close',
    description:
      'Close a document tab; with unsaved changes, pass --save or --discard (it never prompts in the app)'
  },
  args: {
    save: { type: 'boolean', description: 'Save unsaved changes first' },
    discard: { type: 'boolean', description: 'Close without saving, losing unsaved changes' },
    path: {
      type: 'string',
      description: 'With --save: path for a document never saved (.fig, .jam, or .deck by kind)'
    },
    ...appTargetOptions,
    json
  },
  run: ({ args }) => {
    if (args.save && args.discard) {
      printError('Pass either --save or --discard, not both')
      process.exit(1)
    }
    const rpcArgs: Record<string, unknown> = {
      ...appTargetRPCArgs(args),
      ...absolutePath(args.path)
    }
    if (args.save) rpcArgs.unsaved = 'save'
    if (args.discard) rpcArgs.unsaved = 'discard'
    return runAppCommand('close_document', rpcArgs, {
      json: args.json,
      message: (result) =>
        (result as { closed?: boolean }).closed ? ok('Closed document') : 'Document stayed open'
    })
  }
})

export const activate = defineCommand({
  meta: {
    name: 'activate',
    description: 'Bring a document tab to the front, optionally on a given page'
  },
  args: {
    id: { type: 'positional', description: 'Document ID from `documents list`', required: true },
    'page-id': appTargetOptions['page-id'],
    json
  },
  run: ({ args }) =>
    runAppCommand(
      'activate_document',
      appTargetRPCArgs({ 'document-id': args.id, 'page-id': args['page-id'] }),
      { json: args.json, message: () => ok('Activated document') }
    )
})
