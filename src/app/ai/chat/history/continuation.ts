import type { ChatTransport, UIMessage } from 'ai'

/**
 * The history a new request sends: partial tool activity stays in history, unpaired calls do not.
 * A call the person answered in the last reply is paired by the answer, as the agent runs it or
 * reports the denial; one answered in an earlier reply never ran, as a message came after it.
 */
export function requestMessages(messages: UIMessage[]): UIMessage[] {
  const last = messages.length - 1
  return messages
    .map((message, index) => ({
      ...message,
      parts: message.parts.filter(
        (part) =>
          !('toolCallId' in part) ||
          part.state === 'output-available' ||
          part.state === 'output-error' ||
          part.state === 'output-denied' ||
          (part.state === 'approval-responded' && index === last)
      )
    }))
    .filter((message) => message.parts.length > 0)
}

/** Preserve partial tool activity in history but omit unpaired calls from new requests. */
export function resumableTransport(transport: ChatTransport<UIMessage>): ChatTransport<UIMessage> {
  return {
    reconnectToStream: (options) => transport.reconnectToStream(options),
    sendMessages: (options) =>
      transport.sendMessages({ ...options, messages: requestMessages(options.messages) })
  }
}
