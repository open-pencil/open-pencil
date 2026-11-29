# @open-pencil/embed

The messages between an OpenPencil frame and the page around it, for the self-hosted web app and Cloud embeds alike. It depends only on [Valibot](https://valibot.dev) and `@open-pencil/std`.

Attach the frame, connect, and only then give it an address with your page's origin as `embedder`, so your page listens before the frame loads:

```ts
import { connectOpenPencilFrame } from '@open-pencil/embed'

const iframe = document.createElement('iframe')
document.body.append(iframe)
const frame = connectOpenPencilFrame(iframe, {
  origin: 'https://design.example.com',
  // Called when the document is saved in the frame: from the menu, the keyboard, autosave, or
  // before a tab closes. The frame counts it saved once this returns, so throw when it is not.
  save: async ({ file }) => {
    const response = await fetch('/designs/42', { method: 'PUT', body: file })
    if (!response.ok) throw new Error(`The design was not stored (${response.status})`)
    return {}
  }
})
iframe.src = `https://design.example.com/?embedder=${encodeURIComponent(location.origin)}`

await frame.ready
await frame.open(await fetchDesignFile(), { save: true })
frame.on('edited', ({ edited }) => showUnsavedBadge(edited))
const copy = await frame.export()
```

| Message | Direction | What it does |
| --- | --- | --- |
| `open({ file, save })` | page → frame | Opens the file in a tab. With `save`, saving it calls the page's `save`. |
| `export()` | page → frame | Answers the open document as a `.fig` file, and counts it saved, as a download. |
| `save({ file })` | frame → page | Asks the page to keep the file; the document counts as saved once the page answers. |
| `ready` | frame event | The frame listens. |
| `opened({ name })` | frame event | The frame shows a document. |
| `edited({ edited })` | frame event | The document's edits are, or are no longer, unsaved. |

A request that fails rejects with `EmbedRequestError` and the other side's reason. Cloud embeds, which only show a document, say `ready` and `opened` and refuse `open`, `export`, and `save`.

Each side reads only messages from the window it talks to and from the origin it was given, and posts only to that origin. Files cross as `File` objects, so nothing your page holds is detached.
