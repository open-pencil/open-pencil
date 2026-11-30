# @open-pencil/embed

The messages between an OpenPencil frame and the page around it, for the self-hosted web app and Cloud embeds alike. It depends only on [Valibot](https://valibot.dev), [ufo](https://github.com/unjs/ufo), and `@open-pencil/std`.

`embedOpenPencil` puts an OpenPencil frame in place of an element, names your page as its `embedder`, and resolves once the frame answers:

```ts
import { embedOpenPencil } from '@open-pencil/embed'

const editor = await embedOpenPencil('#editor', 'https://design.example.com/', {
  // Called when the document is saved in the frame: from the menu, the keyboard, autosave, or
  // before a tab closes. The frame counts it saved once this returns, so throw when it is not.
  save: async ({ file }) => {
    const response = await fetch('/designs/42', { method: 'PUT', body: file })
    if (!response.ok) throw new Error(`The design was not stored (${response.status})`)
    return {}
  }
})

await editor.open(await fetchDesignFile(), { save: true })
editor.on('edited', ({ edited }) => showUnsavedBadge(edited))
const copy = await editor.export()
```

For a frame your page already has, `connectOpenPencil(iframe, { save })` connects to it; its `src` must name your page's origin as `embedder`. Either way the connection works whether the frame loaded before or after, and `signal` stops waiting for a frame that never answers.

| Message | Direction | What it does |
| --- | --- | --- |
| `open({ file, save })` | page → frame | Opens the file in a tab. With `save`, saving it calls the page's `save`. |
| `export()` | page → frame | Answers the open document as a `.fig` file, and counts it saved, as a download. |
| `save({ file })` | frame → page | Asks the page to keep the file; the document counts as saved once the page answers. |
| `opened({ name })` | frame event | The frame shows a document. |
| `edited({ edited })` | frame event | The document's edits are, or are no longer, unsaved. |

A request that fails rejects with `EmbedRequestError` and the other side's reason. Cloud embeds, which only show a document, connect and say `opened`, and refuse `open` and `export`.

Each side reads only messages from the window it talks to and from the origin it was given, and posts only to that origin. Files cross as `File` objects, so nothing your page holds is detached.
