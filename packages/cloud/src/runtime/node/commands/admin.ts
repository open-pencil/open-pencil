import { createPostgresCloudDatabase } from '#cloud/runtime/postgres/database'
import {
  approveEnrollmentByEmail,
  createEnrollmentService,
  grantDeploymentAdminByEmail,
  pendingCloudMigrations
} from '#cloud/server'
import { defineCommand } from 'citty'

type PostgresCloudDatabase = ReturnType<typeof createPostgresCloudDatabase>

const emailArg = { type: 'positional', description: 'Their email address', required: true } as const

/**
 * Opens the database `DATABASE_URL` names, without the deployment TOML, and refuses one this
 * version's server has not migrated, rather than migrating it under another version.
 */
async function withMigratedDatabase(
  operation: (database: PostgresCloudDatabase) => Promise<unknown>
): Promise<void> {
  const connectionString = process.env.DATABASE_URL
  if (!connectionString) throw new Error('DATABASE_URL must name the deployment database')
  const database = createPostgresCloudDatabase({ connectionString })
  try {
    const pending = await pendingCloudMigrations(database)
    if (pending.length > 0) {
      throw new Error(
        `The database has not run ${pending.join(', ')}; deploy this version or run migrate first`
      )
    }
    console.log(JSON.stringify(await operation(database)))
  } finally {
    await database.destroy()
  }
}

/**
 * Approves a person and makes them a deployment administrator, for a deployment that has none
 * to do it in the console, or records a request for access, as if they had asked here, for an
 * administrator to review in the console; `request` sends no email. It needs only the database.
 */
export default defineCommand({
  meta: {
    name: 'admin',
    description: 'Approve people and grant deployment administrators (needs DATABASE_URL)'
  },
  subCommands: {
    approve: defineCommand({
      meta: { name: 'approve', description: 'Approve a person so they can sign in' },
      args: { email: emailArg },
      run: ({ args }) =>
        withMigratedDatabase(async (database) => ({
          approved: await approveEnrollmentByEmail(database, args.email)
        }))
    }),
    grant: defineCommand({
      meta: {
        name: 'grant',
        description: 'Make a person who has signed in once a deployment administrator'
      },
      args: { email: emailArg },
      run: ({ args }) =>
        withMigratedDatabase((database) => grantDeploymentAdminByEmail(database, args.email))
    }),
    request: defineCommand({
      meta: {
        name: 'request',
        description: 'Record a request for access for an administrator to review'
      },
      args: {
        email: emailArg,
        name: { type: 'positional', description: 'Their name', required: false }
      },
      run: ({ args }) =>
        withMigratedDatabase(async (database) => {
          const outcome = await createEnrollmentService(database).request({
            email: args.email,
            // Every word after the address, so a name needs no quotes.
            name: args._.slice(1).join(' ')
          })
          return outcome === 'recorded' ? { requested: args.email } : { unchanged: args.email }
        })
    })
  }
})
