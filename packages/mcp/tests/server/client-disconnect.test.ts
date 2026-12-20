import { expect, test } from 'bun:test'
import { once } from 'node:events'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { WebSocket } from 'ws'

import { createDeferred } from '@open-pencil/std/async'
import { DEADLINE_MS, withDeadline } from '@open-pencil/std/timing'

import { startServer } from '#mcp/server'

const AUTH_TOKEN = 'test-auth-token'
// Its own socket, so the test runs beside an OpenPencil that has the default one.
const SOCKET_PATH =
  process.platform === 'win32'
    ? null
    : join(tmpdir(), `openpencil-test-disconnect-${process.pid}.sock`)

test('an edit sent over /rpc is cancelled in the app when its client disconnects', async () => {
  const server = await startServer({
    httpPort: 0,
    withTcp: true,
    socketPath: SOCKET_PATH,
    authToken: AUTH_TOKEN,
    enableEval: true,
    mcpRoot: null
  })
  const app = new WebSocket(`ws://127.0.0.1:${server.httpPort}`)
  try {
    const requested = createDeferred<{ id: string }>()
    const cancelled = createDeferred<{ id: string }>()
    app.on('message', (data) => {
      const message = JSON.parse(String(data))
      if (message.type === 'request') requested.resolve(message)
      if (message.type === 'cancel') cancelled.resolve(message)
    })
    await withDeadline(DEADLINE_MS.probe, (signal) => once(app, 'open', { signal }))
    app.send(JSON.stringify({ type: 'register', token: AUTH_TOKEN }))

    const client = request({
      host: '127.0.0.1',
      port: server.httpPort,
      path: '/rpc',
      method: 'POST',
      headers: { authorization: `Bearer ${AUTH_TOKEN}`, 'content-type': 'application/json' }
    })
    // Destroying the request is what the client does here, so its error is expected.
    client.on('error', () => undefined)
    client.end(JSON.stringify({ command: 'eval', args: { code: 'return 1' } }))
    const edit = await withDeadline(DEADLINE_MS.probe, () => requested.promise)
    client.destroy()

    expect((await withDeadline(DEADLINE_MS.probe, () => cancelled.promise)).id).toBe(edit.id)
  } finally {
    app.close()
    await server.close()
  }
})
