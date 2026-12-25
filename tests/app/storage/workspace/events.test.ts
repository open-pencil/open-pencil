import { describe, expect, test } from 'bun:test'

import {
  createStorageWorkspaceEvents,
  type StorageWorkspaceEvent
} from '@/app/storage/workspace/events'

import { pairedRelays } from '#tests/helpers/storage/relay'

const event: StorageWorkspaceEvent = {
  providerId: 'cloud',
  profileId: 'server-a',
  containerId: 'workspace-1',
  documentId: 'canvas-1',
  kind: 'changed'
}

/** Windows of one origin, each with the events it hears. */
function windows(count: number) {
  return pairedRelays(count).map((relay) => {
    const events = createStorageWorkspaceEvents(relay)
    const heard: StorageWorkspaceEvent[] = []
    events.on((received) => heard.push(received))
    return { events, heard }
  })
}

describe('storage events across windows', () => {
  test('reach the other window once, and the window that emitted them once', () => {
    const [here, other] = windows(2)

    other?.events.emit(event)

    expect(here?.heard).toEqual([event])
    expect(other?.heard).toEqual([event])
  })

  test('are not sent on by the windows that hear them', () => {
    const all = windows(3)

    all[0]?.events.emit(event)
    all[1]?.events.emit({ ...event, kind: 'synced' })

    for (const window of all) {
      expect(window.heard.map((heard) => heard.kind)).toEqual(['changed', 'synced'])
    }
  })

  test('ignore a message that is no storage event', () => {
    let receive: (data: unknown) => void = () => undefined
    const events = createStorageWorkspaceEvents({
      post: () => undefined,
      listen(handler) {
        receive = handler
        return () => undefined
      }
    })
    const heard: StorageWorkspaceEvent[] = []
    events.on((received) => heard.push(received))

    receive({ kind: 'changed' })
    receive('changed')
    receive({ ...event, kind: 'deleted' })
    receive(event)

    expect(heard).toEqual([event])
  })

  test('stop arriving once the window no longer hears the others', () => {
    const [here, other] = windows(2)

    here?.events.connect(null)
    other?.events.emit(event)

    expect(here?.heard).toEqual([])
  })
})
