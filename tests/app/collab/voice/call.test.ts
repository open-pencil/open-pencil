import { describe, expect, mock, test } from 'bun:test'

import { effectScope, nextTick } from 'vue'

import { SceneGraph } from '@open-pencil/scene-graph'
import { createDeferred } from '@open-pencil/std/async'
import { createMemoryRooms } from '@open-pencil/test-support/collab/memory-transport'
import { asDouble } from '@open-pencil/test-support/doubles'

import { openRoomSession } from '@/app/collab/session'
import { createVoiceCall } from '@/app/collab/voice/call'
import { createEditorStore } from '@/app/editor/session'
const ROOM = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'

/** A microphone whose prompt stays open until the test answers it. */
function promptingMicrophone() {
  const answer = createDeferred<true>()
  const stopped: string[] = []
  let opened = 0
  const navigator = asDouble<Navigator>({
    mediaDevices: {
      enumerateDevices: mock(async () => [
        { kind: 'audioinput', deviceId: 'mic', label: 'Mic' },
        { kind: 'audiooutput', deviceId: 'speaker', label: 'Speaker' }
      ]),
      getUserMedia: mock(async () => {
        await answer.promise
        const id = `track-${++opened}`
        const track = { id, kind: 'audio', enabled: true, stop: () => stopped.push(id) }
        return asDouble<MediaStream>({
          id: `stream-${opened}`,
          getTracks: () => [track],
          getAudioTracks: () => [track]
        })
      }),
      addEventListener: () => undefined,
      removeEventListener: () => undefined
    }
  })
  return { navigator, answer: () => answer.resolve(true), stopped, opened: () => opened }
}

describe('voice call', () => {
  test('waits for the voice menu before listing devices', async () => {
    const { navigator } = promptingMicrophone()
    const scope = effectScope(true)
    try {
      const call = scope.run(() => createVoiceCall({ navigator }))
      if (!call) throw new Error('Voice call did not start')
      call.outputId.value = 'speaker'
      expect(call.sinkId.value).toBe('')
      await nextTick()
      expect(navigator.mediaDevices.enumerateDevices).not.toHaveBeenCalled()
      expect(navigator.mediaDevices.getUserMedia).not.toHaveBeenCalled()

      call.listDevices()
      await nextTick()
      expect(call.microphones.value.map((device) => device.deviceId)).toEqual(['mic'])
      expect(call.speakers.value.map((device) => device.deviceId)).toEqual(['speaker'])
      expect(call.sinkId.value).toBe('speaker')
      call.listDevices()
      expect(navigator.mediaDevices.enumerateDevices).toHaveBeenCalledTimes(1)
      expect(navigator.mediaDevices.getUserMedia).not.toHaveBeenCalled()
    } finally {
      scope.stop()
    }
  })

  test('joins with the saved microphone when devices are listed while it opens', async () => {
    const rooms = createMemoryRooms()
    const store = createEditorStore(new SceneGraph())
    const session = openRoomSession({
      roomId: ROOM,
      store,
      origin: 'shared',
      joinRoom: rooms.join,
      openSavedCopy: () => ({ whenSynced: Promise.resolve(), destroy: () => undefined })
    })
    const microphone = promptingMicrophone()
    const { mediaDevices } = microphone.navigator
    const listed = createDeferred<MediaDeviceInfo[]>()
    const devices = await mediaDevices.enumerateDevices()
    let listings = 0
    // Only the permission check, the second listing, answers before the microphone opens.
    mediaDevices.enumerateDevices = mock(() =>
      ++listings === 2 ? Promise.resolve(devices) : listed.promise
    )
    const scope = effectScope(true)
    const call = scope.run(() => createVoiceCall({ navigator: microphone.navigator }))
    try {
      if (!call) throw new Error('Voice call did not start')
      call.inputId.value = 'mic'
      call.listDevices()
      const open = mediaDevices.getUserMedia
      mediaDevices.getUserMedia = mock(async (constraints) => {
        const stream = await open(constraints)
        if (microphone.opened() === 2) {
          listed.resolve(devices)
          await nextTick()
        }
        return stream
      })
      microphone.answer()
      await call.join(session)

      expect(call.room.value).toBe(session)
      expect(mediaDevices.getUserMedia).toHaveBeenLastCalledWith({
        audio: expect.objectContaining({ deviceId: { exact: 'mic' } }),
        video: false
      })
      expect(microphone.stopped).toHaveLength(microphone.opened() - 1)
    } finally {
      call?.leave()
      if (call) call.inputId.value = 'default'
      scope.stop()
      session.dispose()
      store.preparationController.dispose()
    }
  })

  test('a room that goes while the microphone prompt is open gets no call and no microphone', async () => {
    const rooms = createMemoryRooms()
    const store = createEditorStore(new SceneGraph())
    const session = openRoomSession({
      roomId: ROOM,
      store,
      origin: 'shared',
      joinRoom: rooms.join,
      openSavedCopy: () => ({ whenSynced: Promise.resolve(), destroy: () => undefined })
    })
    const microphone = promptingMicrophone()
    const scope = effectScope(true)
    const call = scope.run(() => createVoiceCall({ navigator: microphone.navigator }))
    try {
      if (!call) throw new Error('Voice call did not start')
      const joining = call.join(session)
      expect(call.joining.value).toBe(true)

      session.dispose()
      microphone.answer()
      await joining

      expect(call.joining.value).toBe(false)
      expect(call.room.value).toBeNull()
      expect(call.error.value).toBeNull()
      expect(microphone.navigator.mediaDevices.getUserMedia).toHaveBeenCalledWith({
        audio: true,
        video: false
      })
      expect(microphone.opened()).toBeGreaterThan(0)
      expect(microphone.stopped).toHaveLength(microphone.opened())
      expect(session.voice.joined.value).toBe(false)
    } finally {
      scope.stop()
      session.dispose()
      store.preparationController.dispose()
    }
  })
})
