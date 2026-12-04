import { afterAll, beforeAll, describe, expect, test } from 'bun:test'

import {
  accountAuthenticationConfig,
  createAccountAuthenticationFixture,
  createVerifiedCredentialAccount,
  withCookie
} from '#cloud-tests/helpers/account-authentication'
import { contractClient } from '#cloud-tests/helpers/contract'
import { oauthTestApp } from '#cloud-tests/helpers/oauth'
import { responseJSON } from '#cloud-tests/helpers/response'
import {
  cloudAppConnectionsResponseSchema,
  cloudMCPResource,
  parseCloudEmbedPath
} from '#cloud/contract'
import { parseCloudServerConfig } from '#cloud/server'
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import * as v from 'valibot'

const config = parseCloudServerConfig({ ...accountAuthenticationConfig, oauthEnabled: true })
const resource = cloudMCPResource(config.publicURL)
const WIDGET = 'ui://openpencil/document/3'

const textSchema = v.object({
  content: v.tuple([v.object({ type: v.literal('text'), text: v.string() })])
})
const viewSchema = v.object({ name: v.string(), url: v.string(), embed_url: v.string() })

let fixture: Awaited<ReturnType<typeof createAccountAuthenticationFixture>>
let oauth: ReturnType<typeof oauthTestApp>
let person: { userId: string; sessionCookie: string }
let granted: string
let appToken: string

async function workspace(slug: string) {
  const api = contractClient(fixture.app, withCookie(person.sessionCookie).headers)
  return (await api.workspaces.create({ body: { name: slug, slug } })).workspace.id
}

async function withClient<T>(token: string, use: (client: Client) => Promise<T>): Promise<T> {
  const client = new Client({ name: 'widget-test', version: '0.0.0' })
  await client.connect(
    new StreamableHTTPClientTransport(new URL(resource), {
      fetch: async (input, init) => fixture.app.fetch(new Request(input, init)),
      requestInit: { headers: { Authorization: `Bearer ${token}` } }
    })
  )
  try {
    return await use(client)
  } finally {
    await client.close()
  }
}

/** A tool's JSON answer, read with `schema`. */
function json<T extends v.GenericSchema>(result: unknown, schema: T): v.InferOutput<T> {
  return v.parse(
    v.pipe(v.string(), v.parseJson(), schema),
    v.parse(textSchema, result).content[0].text
  )
}

async function createDocument(client: Client, name: string) {
  const created = json(
    await client.callTool({ name: 'create_document', arguments: { name } }),
    v.object({ document: v.object({ id: v.string() }) })
  )
  return created.document.id
}

/** The ticket the widget's embed address carries in its fragment. */
async function viewTicket(client: Client, documentId: string) {
  const view = json(
    await client.callTool({ name: 'view_document', arguments: { document_id: documentId } }),
    viewSchema
  )
  const embed = new URL(view.embed_url)
  expect(parseCloudEmbedPath(embed.pathname)).toEqual({ kind: 'view', id: documentId })
  return { view, ticket: embed.hash.slice(1) }
}

beforeAll(async () => {
  fixture = await createAccountAuthenticationFixture({ config })
  oauth = oauthTestApp(fixture, config.publicURL)
  person = await createVerifiedCredentialAccount(fixture, {
    email: 'widget@example.com',
    name: 'Widget',
    password: 'widget-password-long-enough',
    approved: true
  })
  granted = await workspace('widget-granted')
  const clientId = await oauth.register()
  appToken = (
    await oauth.connect({ clientId, cookie: person.sessionCookie, workspaceId: granted, resource })
  ).access_token
})

afterAll(async () => {
  await fixture.close()
})

describe('MCP document widget', () => {
  test('serves the widget, names it on tools that show a document, and keeps its tool from the model', async () => {
    await withClient(appToken, async (client) => {
      const { tools } = await client.listTools()
      const meta = (name: string) => tools.find((tool) => tool.name === name)?._meta
      expect(meta('create_document')).toEqual({ ui: { resourceUri: WIDGET } })
      expect(meta('render')).toEqual({ ui: { resourceUri: WIDGET } })
      expect(meta('get_page_tree')).toBeUndefined()
      // A view change, such as zooming, shows no widget and destroys nothing.
      expect(meta('zoom_to_fit')).toBeUndefined()
      expect(tools.find((tool) => tool.name === 'zoom_to_fit')?.annotations).toMatchObject({
        readOnlyHint: false,
        destructiveHint: false
      })
      expect(meta('view_document')).toEqual({ ui: { resourceUri: WIDGET, visibility: ['app'] } })
      const { contents } = await client.readResource({ uri: WIDGET })
      expect(contents[0]?.mimeType).toBe('text/html;profile=mcp-app')
      expect(contents[0]?._meta).toEqual({
        ui: {
          csp: { frameDomains: [new URL(config.publicURL).origin] },
          permissions: { clipboardWrite: {} },
          prefersBorder: false
        }
      })
    })
  })

  test('shows one document read-only with a view ticket, and nothing else', async () => {
    await withClient(appToken, async (client) => {
      const shown = await createDocument(client, 'Shown')
      const hidden = await createDocument(client, 'Hidden')
      const { view, ticket } = await viewTicket(client, shown)
      expect(view.name).toBe('Shown')
      expect(view.url).toBe(`${config.publicURL}/documents/${shown}`)
      expect(ticket.startsWith('opv_')).toBe(true)

      const send = (path: string, body?: object) => oauth.send(path, { token: ticket, body })
      expect((await send(`/api/documents/${shown}/summary`)).status).toBe(200)
      // Its room too, to look only (the collaboration tickets' own tests): this server runs none,
      // and answers the ticket as it answers the account itself, not as a scope it lacks.
      const room = await send(`/api/documents/${shown}/collaboration-ticket`, {})
      const ownRoom = await oauth.send(`/api/documents/${shown}/collaboration-ticket`, {
        cookie: person.sessionCookie,
        body: {}
      })
      expect(room.status).toBe(ownRoom.status)
      expect((await send(`/api/documents/${hidden}/summary`)).status).toBe(404)
      expect((await send(`/api/workspaces/${granted}/documents`)).status).toBe(404)
      expect((await send(`/api/documents/${shown}/versions`, { name: 'Kept' })).status).toBe(403)
      // Not a credential for the MCP endpoint, nor for a forged or altered ticket.
      expect((await send('/mcp', {})).status).toBe(401)
      const altered = `${ticket.slice(0, -2)}${ticket.endsWith('A') ? 'B' : 'A'}`
      expect((await oauth.send(`/api/documents/${shown}/summary`, { token: altered })).status).toBe(
        401
      )
    })
  })

  test('stops showing the document while the app is disabled, or may no longer read', async () => {
    const { ticket, shown } = await withClient(appToken, async (client) => {
      const id = await createDocument(client, 'Disabled')
      return { ...(await viewTicket(client, id)), shown: id }
    })
    const summary = () => oauth.send(`/api/documents/${shown}/summary`, { token: ticket })
    expect((await summary()).status).toBe(200)
    await fixture.database.updateTable('oauthClient').set({ disabled: true }).execute()
    expect((await summary()).status).toBe(401)
    await fixture.database.updateTable('oauthClient').set({ disabled: false }).execute()
    expect((await summary()).status).toBe(200)
    await fixture.database
      .updateTable('oauthConsent')
      .set({ scopes: ['offline_access'] })
      .execute()
    expect((await summary()).status).toBe(401)
    await fixture.database
      .updateTable('oauthConsent')
      .set({ scopes: ['documents:read', 'documents:write', 'offline_access'] })
      .execute()
  })

  test('stops showing the document once the app is disconnected', async () => {
    const { ticket, shown } = await withClient(appToken, async (client) => {
      const id = await createDocument(client, 'Disconnected')
      return { ...(await viewTicket(client, id)), shown: id }
    })
    const connections = await responseJSON(
      await oauth.send('/api/account/connections', { cookie: person.sessionCookie }),
      cloudAppConnectionsResponseSchema
    )
    for (const connection of connections.connections) {
      const revoked = await oauth.send('/api/account/connections/revoke', {
        body: { id: connection.id },
        cookie: person.sessionCookie
      })
      expect(revoked.status).toBe(200)
    }
    expect((await oauth.send(`/api/documents/${shown}/summary`, { token: ticket })).status).toBe(
      401
    )
  })
})
