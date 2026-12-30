import type { StorageWorkspaceRelay } from '@/app/storage/workspace/events'

/**
 * Relays for `count` windows of one origin, each reaching every other as a BroadcastChannel does:
 * what one posts arrives at the others, never at itself.
 */
export function pairedRelays(count: number): StorageWorkspaceRelay[] {
  const receivers = Array.from({ length: count }, () => new Set<(data: unknown) => void>())
  return receivers.map((own) => ({
    post(event) {
      for (const others of receivers) {
        if (others === own) continue
        // Structured as a message is: another window gets a copy.
        for (const receive of others) receive(structuredClone(event))
      }
    },
    listen(receive) {
      own.add(receive)
      return () => own.delete(receive)
    }
  }))
}
