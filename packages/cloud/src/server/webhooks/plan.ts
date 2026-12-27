import type { CloudDatabase } from '#cloud/server/db'
import { CLOUD_FEATURE_KEYS, type CloudPolicyContext } from '#cloud/server/policy/keys'
import type { CloudPolicy } from '#cloud/server/policy/policy'
import { workspacePolicyContext } from '#cloud/server/policy/workspace'
import type { Kysely } from 'kysely'

/**
 * Whether a workspace's plan includes webhooks: on unless a plan turns them off. A workspace
 * that is gone has no plan to take them from.
 */
export function webhooksAllowedBy(
  database: Kysely<CloudDatabase>,
  policy: CloudPolicy,
  deploymentMode: CloudPolicyContext['deploymentMode']
): (workspaceId: string) => Promise<boolean> {
  return async (workspaceId) => {
    const context = await workspacePolicyContext(database, { workspaceId }, { deploymentMode })
    return context ? policy.boolean(CLOUD_FEATURE_KEYS.webhooks, true, context) : false
  }
}
