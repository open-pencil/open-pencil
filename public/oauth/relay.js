// Relays an OAuth redirect to the editor that started sign-in, over the channel named after this
// page (`/oauth/<provider>.html`). The editor validates the state, exchanges the code, and closes
// this window.
const provider = /^\/oauth\/([a-z]+)\.html$/.exec(window.location.pathname)?.[1]
if (provider) {
  const channel = new BroadcastChannel(`open-pencil:${provider}-oauth`)
  // A BroadcastChannel reaches only this origin's documents, so its postMessage takes no target origin.
  // oxlint-disable-next-line unicorn/require-post-message-target-origin
  channel.postMessage(window.location.search)
  channel.close()
  window.close()
}
