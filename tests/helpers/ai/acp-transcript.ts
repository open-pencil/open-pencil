import type { SessionUpdate } from '@agentclientprotocol/sdk/unstable'
import { readUIMessageStream, type UIMessage, type UIMessageChunk } from 'ai'

import { appendAll } from '@open-pencil/std/arrays'

import { createUpdateMapper } from '@/app/ai/agents/acp/events'
import { classifyToolState } from '@/components/chat/tool/state'

/** The message the chat builds from one turn's updates, as the transport streams them. */
export async function transcript(updates: SessionUpdate[]): Promise<UIMessage['parts']> {
  const mapper = createUpdateMapper('turn')
  const chunks: UIMessageChunk[] = [{ type: 'start' }, { type: 'start-step' }]
  for (const update of updates) appendAll(chunks, mapper.map(update))
  appendAll(chunks, [
    ...mapper.end(),
    { type: 'finish-step' },
    { type: 'finish', finishReason: 'stop' }
  ])
  const stream = new ReadableStream<UIMessageChunk>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(chunk)
      controller.close()
    }
  })
  let message: UIMessage | undefined
  for await (const next of readUIMessageStream({ stream })) message = next
  return (message?.parts ?? []).filter((part) => part.type !== 'step-start')
}

/** What the chat shows of a tool call; null for any other part. */
export function shown(part: UIMessage['parts'][number]) {
  if (!('toolCallId' in part)) return null
  const output = 'output' in part ? part.output : undefined
  return {
    type: part.type,
    input: part.input,
    state: classifyToolState({ toolName: part.type.slice(5), state: part.state, output }),
    output,
    errorText: 'errorText' in part ? part.errorText : undefined
  }
}
