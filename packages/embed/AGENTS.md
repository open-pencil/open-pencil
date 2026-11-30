# Embed

The messages between an OpenPencil frame and the page around it. The self-hosted web app (`src/app/document/io/embedder.ts`) and Cloud embeds (`src/views/embed/EmbedView.vue`) speak the same protocol through this package, and host pages connect with `embedOpenPencil` or `connectOpenPencil`.

- The package depends on `@open-pencil/std`, Valibot, and ufo only, never Vue or app code, so a host page installs nothing else (`packages/embed/package.json`).
- Addresses are read and built with ufo (`getQuery`, `parseURL`, `withQuery`), and only an origin's final form comes from `URL`, since that is how the browser writes `MessageEvent.origin` (`src/frame.ts`).
- Every method and event is declared once in `src/protocol.ts`, with Valibot schemas both sides check: a request's arguments where it is answered, its answer where it was asked, and an event where it is heard. A new message goes there, never into one side (`packages/embed/tests/port.test.ts`).
- A side reads only messages its peer window posts from the origin it was given, and posts only to that origin, never `*`; a frame answers no page whose `?embedder=` `readEmbedderOrigin` refused (`packages/embed/tests/port.test.ts`).
- Files travel as `File` objects, which the browser hands across without copying or detaching anything, never as transferred buffers (`src/protocol.ts`).
- Changing a message's meaning or shape bumps `EMBED_PROTOCOL_VERSION`; adding a method or event does not (`src/protocol.ts`).
