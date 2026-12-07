import { readFile } from 'node:fs/promises'

import { createAccountEntitlementRepository, parseStaticEntitlementsTOML } from '#cloud/server'
import { defineCommand } from 'citty'
import { parse as parseTOML } from 'smol-toml'

import { withNodeCloudDatabase } from '../database'
import { entitlementWriteRefusal } from './refusal'

type EntitlementRepository = ReturnType<typeof createAccountEntitlementRepository>
type EntitlementOperation = 'get' | 'set' | 'clear'

const accountArg = {
  type: 'string',
  description: "The account's user ID",
  valueHint: 'user id',
  required: true
} as const
const dryRunArg = {
  type: 'boolean',
  description: 'Show what would change without writing'
} as const

async function withAccount(
  operation: EntitlementOperation,
  account: string,
  dryRun: boolean,
  run: (repository: EntitlementRepository, userId: string) => Promise<unknown>
): Promise<void> {
  await withNodeCloudDatabase(async (database, config) => {
    const refusal = entitlementWriteRefusal(config, operation, dryRun)
    if (refusal) throw new Error(refusal)
    const repository = createAccountEntitlementRepository(database)
    // A plan is stored under the account as the user table spells it, which policy reads.
    const userId = await repository.account(account)
    if (!userId) throw new Error(`No account ${account}`)
    console.log(JSON.stringify(await run(repository, userId)))
  })
}

export default defineCommand({
  meta: { name: 'entitlements', description: "Inspect or set an account's entitlements" },
  subCommands: {
    get: defineCommand({
      meta: { name: 'get', description: "Show an account's stored entitlements" },
      args: { account: accountArg },
      run: ({ args }) =>
        withAccount('get', args.account, false, async (repository, userId) => ({
          entitlement: await repository.get(userId)
        }))
    }),
    set: defineCommand({
      meta: { name: 'set', description: "Replace an account's entitlements from a TOML file" },
      args: {
        account: accountArg,
        file: {
          type: 'string',
          description: 'The entitlements TOML',
          valueHint: 'path',
          required: true
        },
        'dry-run': dryRunArg
      },
      async run({ args }) {
        const dryRun = args['dry-run'] === true
        const values = parseStaticEntitlementsTOML(parseTOML(await readFile(args.file, 'utf8')))
        await withAccount('set', args.account, dryRun, async (repository, userId) =>
          dryRun
            ? { dryRun, userId, values }
            : { entitlement: await repository.set(userId, values, 'cli') }
        )
      }
    }),
    clear: defineCommand({
      meta: { name: 'clear', description: "Remove an account's stored entitlements" },
      args: { account: accountArg, 'dry-run': dryRunArg },
      async run({ args }) {
        const dryRun = args['dry-run'] === true
        await withAccount('clear', args.account, dryRun, async (repository, userId) => {
          if (dryRun) return { dryRun, cleared: false, userId }
          await repository.clear(userId)
          return { cleared: true, userId }
        })
      }
    })
  }
})
