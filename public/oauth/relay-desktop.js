// Hands an OAuth redirect to the desktop app, for the provider this page is named after
// (`/oauth/<provider>-desktop.html`). The app validates the state and exchanges the code, which is
// useless without the verifier that never leaves the app.
const provider = /^\/oauth\/([a-z]+)-desktop\.html$/.exec(window.location.pathname)?.[1]
if (provider) {
  const target = `openpencil://oauth/${provider}${window.location.search}`
  document.getElementById('return')?.setAttribute('href', target)
  window.location.replace(target)
}
