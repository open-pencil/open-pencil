import { watch } from 'vue'
import type { Awareness } from 'y-protocols/awareness'

import type { Color } from '@open-pencil/scene-graph/primitives'

import type { EditorStore } from '@/app/editor/active-store'
import { presenceOf, setOwnerColor } from '@/app/presence/registry'
import { MAX_AGENTS_PER_PEER } from '@/app/presence/schema'
import type { AgentPresence } from '@/app/presence/types'

/**
 * The agents peers are shown: as many as they accept, since a peer drops a longer list whole.
 * Agents at work come first, so a resting one gives way rather than one the room watches.
 */
function publishedAgents(agents: readonly AgentPresence[]): AgentPresence[] {
  if (agents.length <= MAX_AGENTS_PER_PEER) return [...agents]
  const working = agents.filter((agent) => agent.status !== 'idle')
  const resting = agents.filter((agent) => agent.status === 'idle')
  return [...working, ...resting].slice(0, MAX_AGENTS_PER_PEER)
}

/** Publish our agents to the room while connected; they take our collaborator color. */
export function publishLocalAgents(
  store: EditorStore,
  getAwareness: () => Awareness | null,
  color: Color
): () => void {
  setOwnerColor(store, color)
  const stop = watch(
    presenceOf(store).agents,
    (agents) => getAwareness()?.setLocalStateField('agents', publishedAgents(agents)),
    { immediate: true }
  )
  return () => {
    stop()
    setOwnerColor(store, null)
  }
}
