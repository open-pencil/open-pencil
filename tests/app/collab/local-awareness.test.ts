import { describe, expect, test } from 'bun:test'

import { Awareness } from 'y-protocols/awareness'
import { Doc } from 'yjs'

import { SceneGraph } from '@open-pencil/scene-graph'
import { isRecord } from '@open-pencil/std/records'

import { publishLocalAgents } from '@/app/collab/local-awareness'
import { createEditorStore } from '@/app/editor/session'
import { addAgent } from '@/app/presence/registry'
import { MAX_AGENTS_PER_PEER, parsePeer } from '@/app/presence/schema'
import type { AgentPresence } from '@/app/presence/types'

/** A room's awareness, as our side of a connection publishes to it. */
function room() {
  const awareness = new Awareness(new Doc())
  const published = (): AgentPresence[] => {
    const agents: unknown = awareness.getLocalState()?.agents
    return Array.isArray(agents) ? agents.filter(isAgent) : []
  }
  return { awareness, published }
}

function isAgent(value: unknown): value is AgentPresence {
  return isRecord(value) && typeof value.id === 'string'
}

describe('publishing our agents to a room', () => {
  test('sends no more agents than peers accept, the ones at work first', () => {
    const store = createEditorStore(new SceneGraph())
    const { awareness, published } = room()
    const agents = Array.from({ length: MAX_AGENTS_PER_PEER + 4 }, () => addAgent(store, 'mcp'))
    // The last ones to start are the ones at work.
    for (const agent of agents.slice(-3)) agent.update({ status: 'editing' })
    const stop = publishLocalAgents(store, () => awareness, { r: 1, g: 0, b: 0, a: 1 })
    try {
      expect(published()).toHaveLength(MAX_AGENTS_PER_PEER)
      const ids = published().map((agent) => agent.id)
      for (const agent of agents.slice(-3)) expect(ids).toContain(agent.id)
      // A peer reads every one of them rather than dropping the list.
      const peer = parsePeer(1, { user: { name: 'Ann' }, agents: published() })
      expect(peer?.agents).toHaveLength(MAX_AGENTS_PER_PEER)
    } finally {
      stop()
      awareness.destroy()
      store.preparationController.dispose()
    }
  })
})
