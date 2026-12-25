import dns from 'node:dns/promises'
import { isIP } from 'node:net'

import { isPublicRoutableHost } from '@better-auth/core/utils/host'

import { hasErrorCode } from '@open-pencil/std/errors'

/** What `node:dns` answers for a name with no records of the type asked for. */
const NO_RECORDS = ['ENODATA', 'ENOTFOUND']

/**
 * The host's addresses of one family, through the Workers runtime's DNS over HTTPS, which also
 * answers with the names a CNAME points to.
 */
async function addresses(resolve: (hostname: string) => Promise<string[]>, hostname: string) {
  try {
    return (await resolve(hostname)).filter((answer) => isIP(answer) !== 0)
  } catch (error) {
    if (hasErrorCode(error, ...NO_RECORDS)) return []
    throw error
  }
}

/**
 * Whether `hostname` resolves, and only to public addresses. A Worker cannot pin the address its
 * `fetch` connects to, so a caller checks this and then fetches by name; a Worker's `fetch`
 * refuses IP literals and reaches private networks only through a VPC binding, so a host that
 * changes its answer between the two lookups is left the public internet to point at.
 */
export async function resolvesPublicly(hostname: string): Promise<boolean> {
  const found = (
    await Promise.all([
      addresses((name) => dns.resolve4(name), hostname),
      addresses((name) => dns.resolve6(name), hostname)
    ])
  ).flat()
  return found.length > 0 && found.every((address) => isPublicRoutableHost(address))
}
