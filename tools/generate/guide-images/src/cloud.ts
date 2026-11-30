import {
  request,
  type APIRequestContext,
  type APIResponse,
  type Browser,
  type BrowserContext
} from '@playwright/test'
import * as v from 'valibot'

import { buildScene, openApp, settle } from './app.ts'
import { gallery, playlist, SCENE_RADIUS, tags } from './scenes.ts'

/**
 * A local Cloud server, from `bun run cloud:dev`, and the address of the mail it captures. Cloud
 * pictures are taken there, signed in as Alex, in a team workspace this file fills.
 */
export const CLOUD_ORIGIN = process.env.GUIDE_IMAGES_CLOUD
const MAIL_ORIGIN = process.env.GUIDE_IMAGES_MAIL

const PASSWORD = 'guide-images-password'

export interface Person {
  name: string
  email: string
}

export const ALEX: Person = { name: 'Alex Morgan', email: 'alex@example.com' }
export const SAM: Person = { name: 'Sam Lee', email: 'sam@example.com' }
const RILEY: Person = { name: 'Riley Chen', email: 'riley@example.com' }
/** Someone outside the workspace, invited to the main document alone. */
const JORDAN: Person = { name: 'Jordan Blake', email: 'jordan@example.com' }

/** The team workspace the pictures show, and the documents in it with what each one holds. */
export const TEAM = 'Studio'
/**
 * A design on a square board, so the cover Cloud draws from the top of the page shows the board
 * rather than the page's colour around a card's rounded corners.
 */
const board = (jsx: string) =>
  `<Frame name="Board" w="hug" h="hug" p={40} bg="#E9ECF1">${jsx}</Frame>`
const DOCUMENTS: Record<string, string> = {
  'Music app': board(playlist()),
  'Album covers': board(gallery()),
  'Genre tags': board(tags()),
  'Weekly report':
    board(`<Frame name="Report" w={240} h="hug" flex="col" gap={12} p={20} bg="#FFFFFF" rounded={${SCENE_RADIUS}}>
    <Text size={16} weight={600} color="#18181B">Weekly report</Text>
    <Text size={13} color="#71717A">Plays are up 12% this week.</Text>
    <Frame name="Action" flex="row" px={14} py={8} rounded={8} bg="#2563EB"><Text size={13} weight={600} color="#FFFFFF">Open</Text></Frame>
  </Frame>`)
}
/** The document the version history and sharing pictures open. */
export const MAIN_DOCUMENT = 'Music app'
const DELETED = ['Old landing page', 'Logo sketches']
/** Named versions of the main document, oldest first, each with how many songs it shows. */
const VERSIONS: Array<{ title: string; description: string; songs: number }> = [
  { title: 'First layout', description: 'One song to set the spacing', songs: 1 },
  { title: 'Full playlist', description: 'All three songs, ready for review', songs: 3 }
]

/** A workspace or a document, as the server lists them. */
const listedSchema = v.object({ id: v.string(), name: v.string() })
type Listed = v.InferOutput<typeof listedSchema>
const invitationSchema = v.object({ id: v.string() })

/** How often to look for an email again while it is on its way, and how many times. */
const MAIL_POLL_MS = 1000
const MAIL_POLLS = 30
/** The server's sign-in rate limit counts in windows of about this long. */
const RATE_LIMIT_WAIT_MS = 10_000
const RATE_LIMIT_RETRIES = 12

function cloudOrigin(): string {
  if (!CLOUD_ORIGIN || !MAIL_ORIGIN) {
    throw new Error(
      'Cloud pictures need GUIDE_IMAGES_CLOUD and GUIDE_IMAGES_MAIL, the addresses `bun run cloud:dev` prints'
    )
  }
  return CLOUD_ORIGIN
}

async function succeeded(response: APIResponse): Promise<APIResponse> {
  if (!response.ok()) {
    throw new Error(`${response.url()} answered ${response.status()}: ${await response.text()}`)
  }
  return response
}

/** A successful response's body, checked against `schema`. */
async function read<Schema extends v.GenericSchema>(
  response: APIResponse,
  schema: Schema
): Promise<v.InferOutput<Schema>> {
  const text = await (await succeeded(response)).text()
  const parsed = v.safeParse(v.pipe(v.string(), v.parseJson(), schema), text)
  if (!parsed.success) throw new Error(`${response.url()} answered something unexpected: ${text}`)
  return parsed.output
}

/** The link in the newest email to `email`, waiting for it to arrive. */
async function emailLink(email: string, pattern: RegExp): Promise<string> {
  const mail = await request.newContext({ baseURL: MAIL_ORIGIN, ignoreHTTPSErrors: true })
  try {
    for (let attempt = 0; attempt < MAIL_POLLS; attempt++) {
      const found = await read(
        await mail.get('/api/v1/search', { params: { query: `to:"${email}"` } }),
        v.object({ messages: v.array(v.object({ ID: v.string() })) })
      )
      for (const { ID } of found.messages) {
        const message = await read(
          await mail.get(`/api/v1/message/${ID}`),
          v.object({ Text: v.string() })
        )
        const link = message.Text.match(pattern)?.[0]
        if (link) return link
      }
      await Bun.sleep(MAIL_POLL_MS)
    }
  } finally {
    await mail.dispose()
  }
  throw new Error(`No email to ${email} with a link`)
}

/** Posts to the server's sign-in routes, waiting out its rate limit, which counts every account. */
async function authenticate(api: APIRequestContext, path: string, data: object) {
  for (let attempt = 0; attempt < RATE_LIMIT_RETRIES; attempt++) {
    const response = await api.post(path, { data })
    if (response.status() !== 429) return response
    await Bun.sleep(RATE_LIMIT_WAIT_MS)
  }
  throw new Error(`${path} stayed rate limited`)
}

/** Checks the account as the app does after signing in, which gives it its own workspace. */
async function ready(api: APIRequestContext): Promise<APIRequestContext> {
  await succeeded(await api.get('/api/account/status'))
  return api
}

/** An API client signed in as `person`, whose account is made and confirmed the first time. */
async function signIn(person: Person): Promise<APIRequestContext> {
  const origin = cloudOrigin()
  const api = await request.newContext({
    baseURL: origin,
    ignoreHTTPSErrors: true,
    extraHTTPHeaders: { Origin: origin }
  })
  const credentials = { email: person.email, password: PASSWORD }
  if ((await authenticate(api, '/api/auth/sign-in/email', credentials)).ok()) return ready(api)
  const created = await authenticate(api, '/api/auth/sign-up/email', {
    ...credentials,
    name: person.name
  })
  if (!created.ok()) throw new Error(`Could not sign up ${person.email}: ${await created.text()}`)
  await api.get(await emailLink(person.email, /https:\/\/\S+verify-email\S+/))
  await succeeded(await authenticate(api, '/api/auth/sign-in/email', credentials))
  return ready(api)
}

async function teamWorkspace(alex: APIRequestContext): Promise<Listed> {
  const { workspaces } = await read(
    await alex.get('/api/workspaces'),
    v.object({ workspaces: v.array(listedSchema) })
  )
  const found = workspaces.find((workspace) => workspace.name === TEAM)
  if (found) return found
  const { workspace } = await read(
    await alex.post('/api/workspaces', { data: { name: TEAM } }),
    v.object({ workspace: listedSchema })
  )
  return workspace
}

/** Invites `person` to the workspace as `role` and accepts as them, unless they are a member. */
async function addMember(
  alex: APIRequestContext,
  workspace: Listed,
  person: Person,
  role: 'editor' | 'viewer'
) {
  const { members } = await read(
    await alex.get(`/api/workspaces/${workspace.id}/members`),
    v.object({ members: v.array(v.object({ email: v.string() })) })
  )
  if (members.some((member) => member.email === person.email)) return
  const { invitation, acceptanceURL } = await read(
    await alex.post(`/api/workspaces/${workspace.id}/invitations`, {
      data: { email: person.email, role }
    }),
    v.object({ invitation: invitationSchema, acceptanceURL: v.string() })
  )
  // The link carries its token after the `#`, so it never reaches a server's logs.
  const token = new URL(acceptanceURL).hash.slice(1)
  const member = await signIn(person)
  try {
    await succeeded(
      await member.post(`/api/invitations/${invitation.id}/accept`, { data: { token } })
    )
  } finally {
    await member.dispose()
  }
}

/** Invites `person` to view `document` alone, and accepts as them, unless someone already was. */
async function shareDocument(alex: APIRequestContext, document: Listed, person: Person) {
  // Only this invitation gives anyone the document directly.
  const { grants } = await read(
    await alex.get(`/api/documents/${document.id}/grants`),
    v.object({ grants: v.array(v.unknown()) })
  )
  if (grants.length > 0) return
  const { invitation, token } = await read(
    await alex.post(`/api/documents/${document.id}/invitations`, {
      data: { email: person.email, permission: 'view' }
    }),
    v.object({ invitation: invitationSchema, token: v.string() })
  )
  const guest = await signIn(person)
  try {
    await succeeded(
      await guest.post(`/api/invitations/${invitation.id}/accept`, { data: { token } })
    )
  } finally {
    await guest.dispose()
  }
}

async function documents(alex: APIRequestContext, workspace: Listed) {
  const listed = await read(
    await alex.get(`/api/workspaces/${workspace.id}/documents`),
    v.object({ documents: v.array(listedSchema) })
  )
  return listed.documents
}

async function createDocument(alex: APIRequestContext, workspace: Listed, name: string) {
  const { document } = await read(
    await alex.post(`/api/workspaces/${workspace.id}/documents`, { data: { name } }),
    v.object({ document: listedSchema })
  )
  return document
}

/** Opens a document in the editor, with the automation the pictures use. */
export async function openDocument(
  page: Awaited<ReturnType<BrowserContext['newPage']>>,
  id: string
) {
  await page.goto(`${cloudOrigin()}/documents/${id}?test`)
  await page.waitForFunction(() => {
    try {
      return Boolean(window.openPencil?.getStore?.())
    } catch {
      return false
    }
  })
  // The menu bar comes with the document's session, a moment after the editor.
  await page.getByRole('menuitem', { name: 'File', exact: true }).waitFor({ timeout: 60_000 })
  await settle(page)
}

/** Saves the open document now, with its cover, and waits for it to reach the server. */
async function saved(page: Awaited<ReturnType<BrowserContext['newPage']>>) {
  await page.keyboard.press('ControlOrMeta+S')
  await page.waitForTimeout(5000)
}

async function saveVersion(
  page: Awaited<ReturnType<BrowserContext['newPage']>>,
  title: string,
  description: string
) {
  await page.getByRole('menuitem', { name: 'File', exact: true }).click()
  await page.getByRole('menuitem', { name: /^Save to version history/ }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('textbox').first().fill(title)
  await dialog.getByRole('textbox').nth(1).fill(description)
  await dialog.getByRole('button', { name: 'Save' }).click()
  await settle(page)
}

/** Fills the team workspace once: members, documents with designs, versions, and Trash. */
async function fill(context: BrowserContext, alex: APIRequestContext, workspace: Listed) {
  await addMember(alex, workspace, SAM, 'editor')
  await addMember(alex, workspace, RILEY, 'viewer')

  const existing = await documents(alex, workspace)
  const page = await context.newPage()
  try {
    for (const [name, jsx] of Object.entries(DOCUMENTS)) {
      if (existing.some((document) => document.name === name)) continue
      const document = await createDocument(alex, workspace, name)
      try {
        await openDocument(page, document.id)
        if (name === MAIN_DOCUMENT) {
          for (const version of VERSIONS) {
            await buildScene(page, board(playlist(version.songs)))
            await saved(page)
            await saveVersion(page, version.title, version.description)
          }
        } else {
          await buildScene(page, jsx)
        }
        await saved(page)
      } catch (error) {
        // A document is skipped by name next time, so one left half made would stay that way.
        await deleteForGood(alex, document.id)
        throw error
      }
    }
  } finally {
    await page.close()
  }

  const main = (await documents(alex, workspace)).find(
    (document) => document.name === MAIN_DOCUMENT
  )
  if (main) await shareDocument(alex, main, JORDAN)

  const { documents: trashed } = await read(
    await alex.get('/api/trash'),
    v.object({ documents: v.array(v.object({ name: v.string(), workspaceId: v.string() })) })
  )
  for (const name of DELETED) {
    const inTrash = trashed.some(
      (document) => document.workspaceId === workspace.id && document.name === name
    )
    if (inTrash) continue
    // One a failed run made but didn't delete is reused rather than joined by another.
    const document =
      existing.find((listed) => listed.name === name) ??
      (await createDocument(alex, workspace, name))
    await succeeded(await alex.delete(`/api/documents/${document.id}`))
  }
}

/** Deletes a document and empties it from Trash, so nothing of it is left. */
async function deleteForGood(alex: APIRequestContext, id: string) {
  await succeeded(await alex.delete(`/api/documents/${id}`))
  await succeeded(await alex.delete(`/api/trash/${id}`))
}

/** The address the pictures give the server, as a team's own one would read. */
const SHOWN_HOST = 'cloud.example.com'

/** Shows the local server's address as `SHOWN_HOST` wherever the page prints it. */
export async function showServerAs(page: Awaited<ReturnType<BrowserContext['newPage']>>) {
  await page.evaluate(
    ([local, shown]) => {
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (node.nodeValue?.includes(local))
          node.nodeValue = node.nodeValue.replaceAll(local, shown)
      }
    },
    [new URL(cloudOrigin()).host, SHOWN_HOST]
  )
}

export interface CloudSession {
  /** Alex's browser state, signed in, to start each picture's window from. */
  storageState: Awaited<ReturnType<BrowserContext['storageState']>>
  workspace: Listed
  documents: Record<string, string>
}

/** Signs Alex in, fills the team workspace the first time, and returns what pictures start from. */
export async function prepareCloud(browser: Browser): Promise<CloudSession> {
  const origin = cloudOrigin()
  const alex = await signIn(ALEX)
  try {
    const workspace = await teamWorkspace(alex)
    const context = await browser.newContext({
      ignoreHTTPSErrors: true,
      storageState: await alex.storageState()
    })
    try {
      // The welcome dialog shows once per browser; closing it here keeps it out of every picture.
      const page = await context.newPage()
      await page.goto(origin)
      const welcome = page.getByRole('dialog', { name: 'Welcome to OpenPencil' })
      await welcome.waitFor({ timeout: 60_000 }).catch(() => undefined)
      if (await welcome.isVisible()) await welcome.getByRole('button', { name: 'Close' }).click()
      await settle(page)
      await page.close()

      // New documents take their page colour from the theme, and a light page reads in both.
      const themed = await context.newPage()
      await openApp(themed, origin, 'light')
      await themed.close()
      await fill(context, alex, workspace)
      const byName = Object.fromEntries(
        (await documents(alex, workspace)).map((document) => [document.name, document.id])
      )
      return {
        storageState: await context.storageState({ indexedDB: true }),
        workspace,
        documents: byName
      }
    } finally {
      await context.close()
    }
  } finally {
    await alex.dispose()
  }
}
