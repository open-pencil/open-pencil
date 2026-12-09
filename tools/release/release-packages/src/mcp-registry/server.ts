import * as v from 'valibot'

export const MCP_REGISTRY_URL = 'https://registry.modelcontextprotocol.io'

/** The domain whose DNS record proves we own the `dev.openpencil/*` names. */
export const MCP_REGISTRY_DOMAIN = 'openpencil.dev'

/** The npm package the registry entry describes, and the entry's metadata beside it. */
export const MCP_PACKAGE_DIRECTORY = 'packages/mcp'

const manifestSchema = v.object({
  name: v.string(),
  version: v.string(),
  mcpName: v.string()
})

const serverSchema = v.looseObject({
  name: v.string(),
  packages: v.pipe(
    v.array(v.looseObject({ registryType: v.literal('npm'), identifier: v.string() })),
    v.length(1)
  )
})

function parseFile<T extends v.GenericSchema>(schema: T, text: string, file: string) {
  const result = v.safeParse(v.pipe(v.string(), v.parseJson(), schema), text)
  if (!result.success) {
    throw new Error(`${file} is invalid: ${result.issues.map((issue) => issue.message).join('; ')}`)
  }
  return result.output
}

/**
 * The registry entry for one npm release. `server.json` holds everything but the version, which
 * the release supplies for the entry and its package alike: a published version is permanent, so
 * the entry always names the npm version it starts.
 */
export function releaseServer(serverText: string, manifestText: string) {
  const server = parseFile(serverSchema, serverText, 'server.json')
  const manifest = parseFile(manifestSchema, manifestText, 'package.json')
  const [npmPackage] = server.packages
  if (manifest.mcpName !== server.name) {
    throw new Error(`mcpName ${manifest.mcpName} does not match the registry name ${server.name}`)
  }
  if (npmPackage.identifier !== manifest.name) {
    throw new Error(`server.json describes ${npmPackage.identifier}, not ${manifest.name}`)
  }
  return {
    ...server,
    version: manifest.version,
    packages: [{ ...npmPackage, version: manifest.version }]
  }
}

/** Where the registry answers for one published version of an entry. */
export function serverVersionURL(name: string, version: string): string {
  return `${MCP_REGISTRY_URL}/v0.1/servers/${encodeURIComponent(name)}/versions/${encodeURIComponent(version)}`
}

/** Where npm answers for one published version of the entry's package, as the registry checks it. */
export function npmVersionURL(identifier: string, version: string): string {
  return `https://registry.npmjs.org/${identifier}/${encodeURIComponent(version)}`
}
