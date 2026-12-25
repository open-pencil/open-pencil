import { onTestFinished } from 'bun:test'

import { cloudTestConfig } from '#cloud-tests/helpers/config'
import { contractClient } from '#cloud-tests/helpers/contract'
import { createCloudTestDatabase } from '#cloud-tests/helpers/database'
import { createMemoryObjectStore } from '#cloud-tests/helpers/objects'
import {
  createBetterAuthAdapter,
  createCloudApp,
  type CloudActor,
  type CloudServerConfig
} from '#cloud/server'

type CloudServices = Parameters<typeof createCloudApp>[0]

export type CloudTestAppOptions = Partial<
  Omit<CloudServices, 'auth' | 'config' | 'database' | 'objects' | 'resolveSession'>
> & {
  config?: CloudServerConfig
  /** Whom requests come from, or null for nobody signed in; Alice when not given. */
  actor?: CloudActor | null
  /** `unusedAuthAdapter` keeps Better Auth away from the test's database (`helpers/auth.ts`). */
  auth?: (config: CloudServerConfig, database: CloudServices['database']) => CloudServices['auth']
}

export const alice: CloudActor = { userId: 'alice', email: 'alice@example.com', name: 'Alice' }

/**
 * A Cloud app over a database and object store of the test's own. The database closes when the
 * test finishes, so call this inside a test rather than from a `beforeAll`.
 */
export async function cloudTestApp({ actor = alice, ...options }: CloudTestAppOptions = {}) {
  const runtime = await createCloudTestDatabase()
  onTestFinished(() => runtime.close())
  const objects = createMemoryObjectStore()
  const serve = (
    currentActor: () => CloudActor | null,
    {
      config = cloudTestConfig(),
      auth = createBetterAuthAdapter,
      ...services
    }: Omit<CloudTestAppOptions, 'actor'>
  ) =>
    createCloudApp({
      ...services,
      config,
      database: runtime.database,
      auth: auth(config, runtime.database),
      objects: objects.store,
      resolveSession: async () => currentActor()
    })

  let current = actor
  const app = serve(() => current, options)
  return {
    runtime,
    objects,
    app,
    api: contractClient(app),
    /** Sends every later request as `next`. */
    as(next: CloudActor | null) {
      current = next
    },
    /** Another app over the same database and files, answering `reader` alone. */
    appFor: (reader: CloudActor | null, services: Omit<CloudTestAppOptions, 'actor'> = {}) =>
      serve(() => reader, services)
  }
}
