# Changelog

## Unreleased

## 0.19.0 — 2026-12-24

OpenPencil 0.19 brings Lottie animations in as editable layers with keyframes on the timeline, and exports any frame and its timeline back as Lottie or dotLottie. Frames with motion, working controls, or shaders play in place on the canvas while you edit around them. DESIGN.md design systems open as specs that stay in step with the document's variables and text styles, and the AI chat can plan in a spec on the canvas before it builds. A component browser tries variants, properties, and slots before inserting, and a library is now simply the file that publishes it. Layers can be sized relative to their parent or the viewport, skewed or laid on isometric faces, and searched with find and replace, boards gain FigJam's quick-add handles, and AI chat and coding agents can import web pages as layers and generate images on a ChatGPT plan. Instances keep their overrides through component edits, swaps, and `.fig` saves, large files open, save, and pan faster, and the macOS app draws at up to 120 fps. Update everyone who edits a shared document together: once this version opens a Cloud document for editing, earlier versions can only view it. If you installed a 0.19.0 beta from the `.deb` or `.rpm` package, remove it before installing 0.19.0, since Linux package managers rank the betas above the release.

### Breaking changes

- `resizedChildRect` moves from `@open-pencil/scene-graph/resize` to `@open-pencil/scene-graph/constraints`, beside `resizedInPlace` (#2835).
- `DownloadedFontCache`, `FontManager.setDownloadedFontCache`, and `FontManager.loadCachedFont` are removed from `@open-pencil/core`, and font resolution no longer has a `cache` candidate source. A host now imports `fontManager` and the `WebFontStore` type from `@open-pencil/core/text` and passes a store (`getItem`, `setItem`, `getItemRaw`, `setItemRaw`) to `fontManager.setWebFontStore` (#2863).
- A library is the file that publishes it: publishing keeps the version in the file and saves it, and files that use the library save where it is (a library file next to them, a document in their bucket, their Cloud workspace, or the community gallery), so they find it on any computer. The Local, Storage, and Workspace switch in Manage libraries is gone, as is publishing into the browser; publish a library that lived only in a browser again from its file. Versions already read stay readable, so files that use them still open (#2912).
- `openpencil libraries publish` publishes a `.fig` file into the file itself and no longer takes `--root`, `--previous`, or `--write`, and `openpencil libraries list` takes a file and shows the library it publishes and the libraries it uses. The `@open-pencil/cli/library` export and its `FileSystemLibraryCatalog` are removed (#2912).
- Layers inside instances are named after the component layers they copy, in Figma's `I<instance>;<layer>` form, so they keep the same IDs each time a `.fig` file opens, and a variant switch gives them new ones. Overrides are kept once, on the outermost instance: `instanceOverrides` records each overridden field's value instead of `true`, and `setInstanceOverride` from `@open-pencil/scene-graph/instances/overrides` takes that value as its fourth argument. Libraries published earlier are converted when they load, and earlier versions refuse libraries this version publishes instead of misreading them (#2564, #2568, #2826).
- `STYLE_LINK_FIELDS` moves from `@open-pencil/scene-graph/shared-styles` to `@open-pencil/scene-graph/fields` (#2568).
- `INSTANCE_SYNC_TEXT_PROPS` is no longer exported from `@open-pencil/scene-graph/instances`: `INSTANCE_FIELDS` names every field a copy takes from its layer, and `isOverridableField` says which an instance may override (#2601).
- In peer-to-peer rooms, everyone needs this version to work together: earlier versions can't join, and rooms saved earlier are converted when they load (#2601, #3070).
- `instanceSwapPropertyIds` moves from `@open-pencil/scene-graph/transfer` to `@open-pencil/scene-graph/instances/overrides`, beside `swapPropertyIds` and `instanceSwapLookup` (#2601).
- Once this version opens a Cloud document for editing, earlier versions can only view that document until they are updated, and layers there may be missing or look wrong in them. Edits made offline before the switch stay on that device and are sent after updating. Self-hosted Cloud servers should be upgraded, with their database migrated, before anyone opens shared documents with this version (#2830, #3070).
- `sharedStylePatch` from `@open-pencil/scene-graph/shared-styles` takes the scene graph as its first argument, which it reads the enclosing instances' scales from (#2916).
- `reserve` and `reserveInTransaction` of `createStorageQuotaService` from `@open-pencil/cloud/server` take the uploads to reserve storage for as a list: write `uploads: [{ uploadId, bytes }]` for `uploadId, bytes` (#2993).
- The `indent` option of `serializeHTML` and `serializeNode` from `@open-pencil/dom-css/export` takes a function that says which elements to indent inside: write `indent: () => true` for `indent: true` (#3019).
- The chat attachment messages of `@open-pencil/vue/i18n`, such as `attachImages` and `dropImagesLimit`, moved from the `ai` namespace to `ai/attachments`: read them with `useMessages('ai/attachments')` or `messageStores['ai/attachments']` (#3042).
- The stroke messages of `@open-pencil/vue/i18n`, such as `strokeCap` and `strokeAlignInside`, moved from the `panels` namespace to `panels/stroke`: read them with `useMessages('panels/stroke')` or `messageStores['panels/stroke']` (#2975).
- `alignOptions`, `capOptions`, and `joinOptions` of `useStrokeControls` from `@open-pencil/vue/controls/stroke` are computed refs that follow the interface language: read their `value` (#2975).
- In the Vue SDK, `updateBorderWeight` of `useStrokeControls` and `setSpacing` of `useSelectionLayout` preview a value: end the edit with `commitBorderWeight` or `cancelBorderWeight`, and `flushSpacing` or `cancelSpacing`. `commitMiterLimit` takes no value and commits what `updateMiterLimit` previewed (#3048).
- `SceneNode.textDecorationThickness` and `textUnderlineOffset`, and the same style run fields, are `{ value, unit }` objects in pixels or percent, or `null` for automatic; plain numbers in saved rooms are read as pixels (#3070).
- `isUnusedDeletedComponent` is no longer exported from `@open-pencil/fig/node-change`: `unusedKeptComponents` from `@open-pencil/scene-graph/instances` lists the deleted components no instance uses (#3078).
- The MCP server and self-hosted Cloud need Node.js 22.12 or later (#2930).

### Added

- Placing or dropping a Lottie `.json` or `.lottie` file brings it in as editable layers with keyframes on the timeline; the Design panel shows it as an animation, lists what was left out, and can reset or detach it. Until its layers are edited, an imported animation plays on the canvas and in preview exactly as its file does, including what the import leaves out, exports to Lottie and dotLottie as that file, and plays in HTML, Vue, and React export with the dotLottie player (#2938, #2943, #2959).
- A frame and its timeline export as a Lottie animation, or as a smaller `.lottie` file that keeps its images as files, from the export panel, `openpencil export -f lottie` or `-f dotlottie`, and Figma's dotLottie export settings (#2923, #2933).
- Vector paths can change shape over time on a Shape lane in the timeline, and Lottie shape animations import that way (#2939).
- The gallery has a Lumen motion example: phone screens, a landing hero, and an isometric stack of skewed screens on looping timelines, micro-interactions, shapes that morph, and Lottie animations brought in, recoloured, and exported (#3021).
- `@open-pencil/core/io/formats/lottie` exports `importLottie` and `readLottieSource`, to bring a Lottie file into a scene graph as editable layers (#3021).
- The export panel and `openpencil export` name the layers an export left something out of, such as an effect SVG or Lottie cannot write (#2923).
- Frames that can play show ▶ beside their name on the canvas. It runs their controls, motion, and shaders in place while you keep editing around them, and several frames can play at once (#3007).
- Settings › Editor sets what the canvas shows beside the names of frames and components: the status, the size, and buttons such as Export as PNG and Add to chat, in the order you choose, with each button shown always, on hover, or not at all (#3007).
- Design systems in [DESIGN.md](https://github.com/google-labs-code/design.md) files open as a spec with their colors, radii, spacing, typography, and motion as variables and text styles, and stay in step with them: changing a variable or style updates the front matter, and editing a token in the front matter updates the variable or style it came from, as one undo step. DESIGN.md files also import beside design token files, and export from a spec, the Variables window, and `openpencil tokens --format design-md` (#2839, #2843).
- A DESIGN.md spec shows a reference such as `{colors.primary}` in its prose as the token's value, with a swatch for a color, and **Place a DESIGN.md spec** in the Variables window, or `create_spec` with `design_system: true` and `markdown: ""`, makes one from the document's tokens, text styles, and components (#2843).
- The built-in AI chat has a Plan mode: the AI writes its plan as a spec beside the frames it concerns and changes nothing else, and **Build** sends the plan, with your edits on the canvas, as the next message. A coding agent puts a plan you approve in its own Plan mode on the canvas as a spec too, before it builds (#2838).
- Specs an agent places or rewrites in the built-in chat draw on the canvas as their Markdown streams in, as designs it renders do, and collaborators in the room see them too (#2840).
- A component browser (View → Components…) lists the file's and its libraries' components, lays a component set's variants out by property, and tries property values and slot content in a playground before inserting the instance with them. It also opens from the Assets panel, Manage libraries, the page's Components section, and Explore component on a selected instance, which brings the instances in its slots along, and draws its playground and every variant live, on the page's color and in its theme (#2861, #2892, #2934).
- **Add library file…** in Manage libraries turns on a library file from your computer, and Chromium-based browsers remember the library files they were given (#2912).
- A line under the tabs says which library a file can't read and why, with **Allow access**, **Locate…**, or **Retry**; its components keep drawing from the copies in the file (#2912).
- **Go to main component** on an instance of a library's component opens the library's own file at that component (#2912).
- Find and replace searches text and layer names on a page or in the whole document with Cmd/Ctrl+F, lists the matches in the left panel by layer type, marks matching text on the canvas, and replaces one match or all of them, keeping their style and capitals (#1219).
- Layers can be sized Relative, as a share of their parent or of the viewport (the top-level frame), and keep that share as it resizes; CSS export writes it as `%`, `vw`, or `vh`, HTML import reads percentage sizes, design JSX takes `w="50%"` or `w="100vw"`, and a `.fig` file opens in Figma at the size it last laid out at (#2835).
- CSS written for a number token that a formula can compute, such as `calc(var(--space) * 2 + 4px)`, becomes the token's formula, so the canvas draws it and `.fig` files keep it; `set_variable` takes a formula or CSS, and token import reads formulas back (#2835).
- Layers can be laid on the top, left, or right face of an isometric cube, or skewed by any angle, from the Position section, the Object menu, and the canvas menu, and keep their skew in `.fig` files, SVG, CSS, and design JSX (#2992).
- On an open path or a line, choose a round, square, or arrow cap for each end or swap the two from the Stroke panel. Branched paths take one cap for all their ends (#2975).
- Selecting a shape or sticky note on a board shows four handles around it, as in FigJam: clicking one adds a connected copy on that side and starts typing in it, or connects the shape already there, and dragging one draws a connector from that side (#3032).
- Hold Z to zoom as in Figma: click to zoom in, Alt-click to zoom out, or drag to zoom to an area (#2780).
- Resting the pointer on a document tab shows its cover, name, and when it was last edited, as in Figma's desktop app (#2894).
- On Windows, and on Linux with the compact title bar, F10 and Alt+F open the main menu, and tapping Alt focuses its button (#2906).
- Design check findings can be ignored one at a time from the Lint panel, stay ignored on their layer when it is copied or the file is saved, and come back from the panel's Ignored filter; markers and rows name the containers a layer sits in (#2809).
- AI chat and coding agents can import a web page by its address with `import_web_page`, placing it as editable layers beside the current design. A page opened from the web sits in a frame that keeps its address and shows a globe in the Layers panel (#2837).
- The AI chat's image generation also works with a ChatGPT Design model on a paid plan, counting against the plan's image limits, and can follow up to five reference layers where the provider takes them (#2766).
- The layer an AI agent generates an image into pulses on the canvas until the image arrives (#2823).
- The AI chat on an API model can use the tools of your MCP connections, and asks before each call with Allow and Deny (#2751).
- An MCP connection can be tested in Settings before saving it: the editor reports how many tools the server offers, or why it could not connect (#3017).
- OpenCode can run as the desktop app's design agent over ACP, reaching the canvas through the editor's MCP server, and a saved chat continues its agent session (#3054).
- OpenCode Go connects as a model provider in the desktop app, with an API key from the OpenCode Console (#2942).
- AI profiles can use MiniMax M4 for design, review, and image inputs with a direct MiniMax connection (#2858).
- Desktop MCP settings let you choose multiple folders and trust individual folders so agents can open and save documents, fill layers with PNG, JPEG, and WebP images, and export images, SVG, and PDF files there without per-file prompts (#2791).
- Agents that share one MCP connection can name themselves with `agent_name`, so each shows on the canvas under its own name (#2866).
- HTML import draws CSS gradients: `linear-gradient`, `radial-gradient`, and `conic-gradient` backgrounds become linear, radial, and angular gradient fills, placed as the browser lays them out in the element (#3009).
- HTML, Vue, React, and Tailwind exports keep corner smoothing as CSS `corner-shape: superellipse()`, and HTML import reads it back (#3023).
- `openpencil export design.fig -f storybook --csf 4` writes type-safe CSF 4 stories for projects whose `.storybook/preview.ts` uses `definePreview()`, for React or, with `--framework vue`, for Vue; `--preview` names where the stories import it from (#2856).
- Settings › General shows what the desktop app keeps in its cache (downloaded fonts, recent file previews, and everything else) and can clear it (#2863).
- The web app keeps downloaded fonts and the font providers' catalogues in the browser between visits, and Settings › Fonts shows their size, clears them, and can ask the browser to keep them when storage runs low (#2863).
- SDK hosts can keep downloaded fonts between visits with `fontManager.setWebFontStore`: `createIndexedDBFontStore` from `@open-pencil/core/text` keeps them in the page's IndexedDB, and any unstorage instance serves as a store (#2863).
- `@open-pencil/core/cache/resource` exports `ResourceCache`, the bounded least-recently-used cache the editor keeps its resources in (#2912).
- Self-hosted Cloud runs its operator commands from the npm package and the image, with no repository checkout: `openpencil-cloud admin approve <email>` and, after that person signs in once, `admin grant <email>` bootstrap the first administrator, or `node server.mjs admin …` in a one-off container, and `migrate`, `cleanup`, `quota:reconcile`, and `entitlements` ship the same way (#2779).
- Self-hosted Cloud servers can keep password sign-in off their sign-in pages with `listed = false`, for accounts given a password, such as app reviewers'; the form then shows only at `/auth/sign-in?method=password` (#2756).

### Changed

- The AI finds stock photos with `search_stock_photos`, which shows the photos with their descriptions and credits and changes nothing, then fills layers with the ones it picks using `place_stock_photos`, each sized for its layer (#2784).
- stdio MCP clients now go through the desktop app's server, so they follow its folders and ask before using a file outside a trusted folder, as HTTP clients do (#2791).
- A spec an agent places without a position goes to the right of the page's content instead of over it (#2838).
- The model pickers offer GPT-6.3 Astra, Gemini 4 Neon and Hydrogen, GLM-5.4, and Kimi K3.1 Pro, and recommend them for the matching roles; profiles saved with Gemini 4 Argon or GPT-6.2 Astra keep working (#2890).
- S3 storage is called a bucket in Settings and the guide, which say that it stores files and is not a server; teams that want a server run OpenPencil Cloud (#2912).
- `parseFigBuffer`, `createFigDocumentSession` and `materializeFigArchive` in `@open-pencil/fig` keep the images they read as views of the buffer they are given, so callers must not write into that buffer after the call (#2922).
- Variable modes are set from an **Apply variable mode** button in the Page and Appearance headers, as in Figma, and the panel lists only the modes that are set instead of a row for every collection (#2987).
- Share sits at the right end of the properties panel's header, after Present and Preview, as in Figma (#3007).
- The welcome tour, the launch deck, and the planning board show newer features: a menu that opens in preview, a cover title that plays in, and an elbow connector that routes around a sticky (#3021).
- Corner smoothing sits beside the corner radius in Appearance, and under the corners once they are set one by one (#3023).
- Gaps, line height, letter spacing, automatic text sizes, and stroke caps and joins show icons of what they set in the Design panel (#3035).
- Boards show no size label or rotation handle around a selection, as in FigJam; drag from just outside a corner to rotate (#3032).

### Fixed

- Saving a `.fig` file from an older Figma no longer fails when an auto layout frame is set to space between, or uses another value the file's schema lacks (#2644).
- A recovered document keeps the sizes its text took once its fonts loaded, rather than the sizes from before, such as a spec's blocks reopening 100 px tall (#2699).
- Exported files, export ZIPs, design token files, and downloaded documents get names Windows and macOS accept, so names with reserved characters or device names such as `CON` save, and names that differ only by case no longer overwrite each other (#2703).
- Cancelling the browser's Save file picker ends the save without a second filename prompt (#2704).
- Opening a document from Windows Explorer reuses the tab already opened through File → Open, and the file is no longer listed twice in Recent files (#2705, #3063).
- Middle-button panning keeps going when the pointer moves beyond the canvas (#2724).
- An unfinished canvas edit is discarded when the browser cancels its touch gesture (#2727).
- Automation requests that timed out no longer open documents after they are cancelled (#2732).
- Files opened in the browser reload when they are replaced by one with an older timestamp or a different size (#2735).
- HTML, Tailwind and React/Vue component export keep a drop shadow's blend mode (#2741).
- Swapped nested instances in imported `.fig` files take their new component's auto layout, styling, variable bindings, variable modes, and bound size instead of keeping the old component's, and their layers keep their own size when the new component hugs its content (#2742, #2806, #2864, #2926).
- MCP clients in a separate PID namespace can discover the desktop server through its shared Unix socket (#2744).
- An MCP connection without a token saves while system credential access is paused, and a settings save that fails says why (#2751).
- Escape stops following a collaborator or agent again, and Mod+K opens the command palette every time (#2752).
- The missing-font notice no longer flashes and moves the canvas while a face is still loading (#2753).
- Sidebars that were never resized follow the interface size, and resizing one sidebar no longer fixes the other at its current width (#2753).
- An automation client using a document id from another app window or tab, or from before the app reloaded, gets an error telling it to list the open documents instead of reaching another document (#2755).
- Saving a `.fig` document keeps a wrapping auto layout frame's lines spread across the frame instead of reopening them packed together (#2759).
- Undo now reverts an instance detached by a plugin script, an MCP agent or `eval`, and an instance brought back by undoing a detach keeps following its component (#2765).
- PNG, JPEG, and WebP exports of faded groups and masked layers no longer come out darker than they draw (#2768).
- Texts that use a text style now take the style's leading trim, including none when the style sets no trim, and an instance text keeps its own leading trim after saving (#2769).
- Arrow heads on a curve with a handle only at its far end point along the curve instead of along its chord (#2770).
- Mitered corners where a vector's region outline turns at a junction are no longer cut off at the layer's edges (#2771).
- An instance switched to values the set's default variant has lands on that default variant, as a new instance does (#2772).
- A vector's drawn path now scales when its width or height follows a variable (#2776).
- Documents whose instances held two copies of one component layer save again; opening the page removes the extra copy (#2773).
- Stock photos the AI places are credited to their photographer and service in the chat, and photo credits link Unsplash as well as the photographer (#2784).
- Unsplash photos placed larger than 1080 px download at their placed size instead of the full-resolution original (#2784).
- Truncated text in a fixed size box shows every line that fits its height, the last ending in an ellipsis, instead of only the first (#2787).
- Restoring unsaved work from a document saved to a file reopens it attached to that file when the file can still be read and is not open in another tab, with the changes unsaved, so Save writes the file; it warns when the file changed on disk since (#2773).
- Check for Updates gives up after about 20 seconds when the update server stops answering, and offers Try Again instead of checking forever (#2802).
- Frames opened from .fig files keep "strokes included in layout", so auto layout insets their children by the stroke as Figma does (#2803).
- Faint drop shadows and shape gradients on the editor canvas draw with fine grain like Figma instead of visible bands, where the canvas draws with WebGL; text gradients and exports draw as before (#2807).
- The font notice tells a missing font whose text still draws from the glyphs saved in the file apart from a substituted one, and turns substituted once that text is edited (#2808).
- The desktop window can be dragged while the app is loading (#2818).
- Zooming the macOS window with the green button or a title-bar double click now animates with the editor laid out at each size, instead of stretched or clipped (#2819).
- Layer flashes on the canvas animate again instead of freezing on their first frame (#2823).
- Cloud documents no longer gain a copy of each visited page every time they are reopened (#2821).
- Looking through the pages of a Cloud document no longer marks it as changed or asks to save it on closing (#2828).
- Image and vector generation from coding agents over MCP or the CLI no longer fail after 20 seconds; they and web page imports get 5 minutes (#2837).
- An agent tool call that finishes after the document was replaced, such as by the Code panel's preview, now fails instead of reporting layers that are not there (#2837).
- Claude Code's plans stay in OpenPencil's agent folder instead of your `~/.claude/plans`. Its permission window shows a plan once, formatted, instead of also as one long paragraph, and lists every answer to it in full instead of shortening them to "Y…" in one row (#2838).
- Markdown with front matter opens as a spec whose front matter is one block, kept as written, instead of a divider and a heading (#2839).
- A design JSX render with a `<Spec>` whose Markdown places a component instance finishes instead of hanging (#2840).
- Undo after nudging a layer with the arrow keys and then quickly grouping it, or making another edit, takes back that edit and then the nudge in order, instead of moving the layer out of its group's place where its frame could hide it (#2834, #2836).
- A frame stroked on only some sides no longer shows faint lines on its other sides on the canvas (#2831).
- Calendar days outside the shown month and the chat's typing indicator meet text contrast, and the Library badge stays readable on the active variable collection (#2846).
- Screen readers no longer hear an empty heading on untitled settings sections, and loading placeholders on Cloud Home and Trash are announced as statuses (#2846).
- Scrolling tables and the variable collection inspector can be reached and scrolled with the keyboard (#2846).
- Layers an agent places, and other large changes, appear on the canvas in one frame instead of tile by tile, and panning or zooming right after shows no holes where they are; a view that follows an agent shows where it lands whole (#2848).
- `get_jsx` keeps the position of icons in frames without auto layout, so rendering its output places them where they were (#2798).
- MiniMax models on a direct connection keep their reasoning through tool calls instead of losing it on each follow-up request (#2858).
- Web pages opened in the desktop app keep the system fonts the page was drawn in, such as SF Pro, Helvetica, and Times on a Mac and Segoe UI and Arial on Windows, instead of switching to Inter, and on a Mac their text keeps the spacing it had on the page (#2862).
- The desktop app downloads a web font once and loads it from disk afterwards, whatever text it draws and offline too, instead of downloading it again for most documents on every launch (#2863).
- Layers inside instances in imported `.fig` files show their color variables' current values, as in Figma, instead of colors the file saved before the variables changed (#2864).
- Layers whose pattern fill has no source draw Figma's grey placeholder grid instead of solid black (#2864).
- Pasting from Figma no longer fails when the copied layers keep overrides of deleted layers, bindings to variables the copy does not carry, or swaps to components the copy does not carry; those records are skipped, as opening the file skips them (#2865).
- File › Autosave is remembered for documents opened from or saved to a `.fig` file, in open tabs and those opened later, and it pauses instead of overwriting a file another app changed since the document read it (#2867).
- Settings › Recovery › Automatically preserve unsaved work turns off again, and its description says recovery copies do not save the file (#2867).
- The minimap no longer disappears while a layer's thumbnail redraws, and past the content's edge it widens smoothly with the view instead of zooming out and back in each time the view pauses (#2870).
- Layers with a locked aspect ratio keep their proportions when a variable sets only their width or height, on `.fig` import and after switching modes, editing variables or syncing instances (#2871).
- On Windows the app menu opens from a button at the start of the tab bar, so File → Save To… can put a local document in a Cloud workspace (#2875).
- The canvas keeps the views you already looked at for longer, so after panning and zooming elsewhere, coming back to one far more often shows it at once instead of redrawing it over blurry or blank tiles (#2876).
- A translucent `.pen` color, such as `#00000066`, shows its alpha once in Selection colors, the text caret and PPTX export (#2880).
- An icon in a translucent color, such as one picked in the icon color field or a `.pen` icon filled `#00000066`, draws at that alpha instead of opaque (#2880).
- A `.fig` whose variables keep a value for a mode deleted from their collection opens; the value is ignored, as in Figma (#2885).
- Layout grids stay out of exports, thumbnails and Play. Use Shift+G to hide grids and ruler guides together in the editor. New pages keep their ruler guides when you save and reopen a `.fig` file (#2886).
- Layout grids draw over the layers inside and in front of their frame, as in Figma (#2886).
- Imported web pages keep text beside inline boxes and after line breaks on the lines the page set it on, show SVG background pictures and masks loaded from the page, mask with PNG and other raster images, keep transparent text unpainted, scaled boxes at their scaled size, and headings at their font width, paint positioned boxes in the page's order, and no longer wrap balanced headings onto an extra line (#2891).
- SVG pictures with a stylesheet, such as icon sprites, keep the colors of their gradients instead of turning black when imported (#2891).
- Editing a property of an instance whose slot holds two instances of the same component no longer fails (#2892).
- Documents with shaders no longer show unsaved changes as soon as they open (#2894).
- Variants inside a component set no longer show their names on the canvas; only the set is named, as in Figma (#2895).
- A library cached from storage or a Cloud workspace keeps the name and description that source gave it while the source cannot be reached (#2897).
- Saving a document while it is still opening saves it once it is open, rather than an empty copy (#2901).
- Imported web pages repeat SVG background pictures, sized repeated pictures, and repeated masks as the page does, as pattern fills that start where the page's copies do, clip a nested SVG to both its own clip path and its viewport, and keep an SVG mask that crops its picture within that picture (#2902).
- Imported `.fig` layers with a bound width or height land where Figma places them when their parent is resized by a bound size too (#2907).
- A word too long for its line starts on a new line before it breaks, as in Figma (#2910).
- A file that uses a library keeps what it needs to tell what a newer version changes, so it lists the library and takes its updates on a computer that never read the version it uses (#2911).
- A subtract or intersect boolean keeps its result's size when its frame or instance is resized and resized back, when its component changes, and when one of its layers is edited (#2914).
- Binding a layer's width or height to a variable makes that side fixed, as in Figma, instead of leaving it hugging or filling over the bound value (#2918).
- Binding one corner or one stroke side to a variable from MCP or a plugin draws the corners or sides apart, keeping the others at their value, and binding or setting the stroke weight gives every side that weight, as in Figma. Inside an instance, the others keep following the component (#2918, #2941).
- Documents with a few large images that compress well no longer crash the canvas; they draw image previews sized to the view (#2920).
- Converting a Display P3 document to sRGB converts the colors its keyframes animate to as well (#2923).
- Layers written inside a Design JSX `<Instance>` render into its slot, or into a slot named as a prop, and export back there instead of being dropped (#2925).
- On Linux, the hand and zoom cursors match the size of the system cursor on scaled screens (#2927).
- Background blur shows only under a layer's visible fills and its children's, as in Figma: a layer without one no longer blurs what is behind it, and text blurs only under its glyphs (#2928).
- The variable mode field in Appearance and the Page section lines up with the panel's other fields, with its label above a full-width select (#2929).
- Field labels in the properties panel no longer cut off the bottoms of letters such as g and y (#2929).
- Imported HTML keeps focus rings around bordered buttons and fields, and a box's shadow no longer shows through its translucent background (#2934).
- `openpencil` commands that fail print the reason instead of a stack trace (#2935).
- `openpencil export` and `openpencil convert` create the folders their output path names (#2935).
- A layer that a playing timeline turns, scales, or moves inside a faded frame is no longer cut off at that frame's edge (#2938).
- Imported HTML keeps text on the lines the page draws it on, instead of wrapping a line's last word (#2952).
- Editing text on a path in a main component keeps it on its path in every instance, and undo restores it (#1219).
- Overrides inside instances keep their values when the component changes or a nested instance is swapped, and hiding a layer inside an instance is kept as an override (#2568).
- An instance unlocked from its component's aspect ratio stays unlocked after saving and reopening a `.fig` file (#2601).
- Copies inside instances follow their component layer's font style (#2601).
- Setting a stroke's cap or join inside an instance no longer overrides its stroke paints (#2601).
- Instance-swap property values on copied or pasted instances point at the components copied with them (#2601).
- Superscript and subscript text in `.fig` files is drawn with the font's superscript and subscript features and keeps its position when saved (#2601).
- `.pen` files whose layer ids contain `;` open without those layers being read as layers inside instances (#2601).
- A layer inside an instance keeps the value its variable gave it when the variable is unbound, through component and variable edits, as in Figma (#2601, #2941).
- Instance overrides of size limits, wrap, stacking order, clipping, grid style, paragraph indent, list spacing and hanging list markers, leading trim, text decoration style, thickness, offset, colour, and skip ink, and font features survive component edits and saving a `.fig` file (#2601).
- Underlines keep the thickness and offset Figma gives them: Auto draws at the automatic size, and a percentage stays a percentage of the font size instead of being read as pixels and drawn too thick and too low. `.fig` files, scripts, CSS, and design JSX keep the percentage, and the Typography panel shows and edits it (#2601, #3070).
- A scaled instance's size limits, paragraph spacing and indent, list spacing, and decoration lengths scale with it, so its layers keep the sizes Figma gives them (#2601).
- Two people overriding different layers of one instance at the same time in a collaboration room both keep their edits (#2601).
- Failed recovery copies no longer block saving, discarding edits, or turning off recovery (#2701).
- Right-to-left text in an imported or pasted SVG lands on its intended anchor, stylesheets included, and Arabic and Hebrew text in an SVG that sets no direction imports as left-to-right, as browsers draw it, so its punctuation stays in place (#2702).
- Clicking an Unsaved work card twice opens its copy once, different copies open in tabs of their own, and a copy open in one window can no longer be opened or discarded in another (#2721).
- Auto layout frames from older Figma files, and from files saved by earlier OpenPencil versions, shrink past their padding and share Fill room equally, as Figma lays them out. Padded Fill layers in those files can change size the next time they are laid out (#2804).
- Auto layout frames set to Hug or Fill shrink to a maximum size smaller than their padding, and those with a locked aspect ratio that fill less room than their padding take the ratio from the size their padding holds them at, as in Figma (#2804).
- Layers whose visibility or text an instance sets through a component property keep that value when the same instance also holds an older direct override on them (#2805).
- Texts in scaled instances whose font size, line height, or letter spacing is bound to a variable keep the layout Figma saved instead of being measured again (#2916).
- Pasting a copied main component or variant outside its component set creates an instance of it, as duplicating does; pasting a variant back into its set still adds a variant (#2953).
- Design JSX `<Instance>` now resolves component-set variants and component properties named like non-instance props (such as `size`, `step`, `label`, `textAlign`, or `content`), warns on case mismatches against variant properties, and warns how to select the variant or set the property when its name is also a layer prop of the instance, such as `visible` (#2954).
- Resetting an instance inside a slot's content restores its own component's values at once, and its name if it was renamed, without reopening the file or touching its neighbours' edits (#2956).
- Resetting an instance keeps the content of its slots, as in Figma, and the values of its own component properties, and puts back those set on the instances inside it (#2956).
- Resetting a swapped nested instance, or an instance around it, puts back the original component, unless a component property made the swap; resetting an instance inside a swapped one keeps the swap (#2956).
- Instances of a component set from Figma keep their variant values, and can switch variants, after the file is saved and reopened (#2957).
- An instance copied to Figma keeps the values it sets for component properties added in OpenPencil (#2957).
- A copied component keeps its behaviour bound to its properties and variables when it is pasted (#2957).
- Files can be saved after deleting a main component that slot content still uses, and the slot keeps the component's layers (#2962).
- Pages that use a deleted main component open even when a layer was moved out of the component before it was deleted (#2962).
- Settings shows the MCP server as stopped, with the reason, when the desktop app stops a server whose version does not match its own (#2964).
- Nightly desktop builds have a matching MCP server on npm, published as `@open-pencil/mcp@nightly` (#2964).
- A standalone HTML export with its assets as files loads the fonts exported beside it, instead of looking for them in a nested `assets` folder and falling back to another font (#2968).
- Exporting components with Tailwind Variants works in the app again instead of failing to load CSS property data (#2984).
- A stroke whose dash lengths are all zero or include a negative one is drawn solid instead of breaking the canvas (#2984).
- Design JSX reads colors written as strings in paint objects and their gradient stops, so the document can still be saved as a `.fig` file (#2984).
- Text whose color has transparency, written as a string in design JSX, is no longer drawn too faint in styled ranges (#2984).
- The right panel's tabs show as icons until all their labels fit, so Lint and the zoom are no longer cut off when the panel is narrow (#2985, #3063).
- Several MCP agents can edit one document at once: an edit's 20-second limit starts when its turn comes, after up to 5 minutes waiting for other agents' edits ahead of it (#2988).
- An editing tool call that its MCP client cancels or stops waiting for no longer runs in the app afterwards (#2988).
- Undo and redo pressed while a value or a keyframe is being dragged drop the drag, instead of the drag overwriting what they changed (#2991).
- Skewed layers from Figma files and CSS open skewed instead of squared off, and stretching a rotated layer unevenly in a selection skews it as Figma does (#2992).
- Undoing a drag out of a rotated frame gives the layer back its rotation (#2992).
- Saving a Cloud document with many new images no longer fails while the server prepares their uploads (#2993).
- Components on a .fig file's internal canvas export as they draw instead of as an empty image (#2995).
- Typing a negative number such as `-20` into a number field sets that value, as in Figma, instead of subtracting it from the current one, and works on a mixed selection. `+10` likewise sets 10; to add to the current value, type `+10` after it (#3003).
- An imported `<img>` or video poster keeps its background color and backgrounds under its picture, where they show through its clear parts, and a `background-position` keyword such as `top right` or a lone `top` places a background on the axis it names (#3009).
- The Cloud MCP list_versions tool takes a cursor and a limit, so agents can page past the newest 50 versions of a document's history (#3014).
- A shadow's Spread field is disabled, with the reason, on layers that ignore spread, such as text, vectors, and frames that don't clip, as in Figma (#3016).
- Diagnostics no longer keep the message of a failed agent script, and no longer count a script that failed or a request that could not connect as an OpenPencil error (#3018).
- HTML code keeps a text with styled runs, paragraphs, lists, or a text stagger on one line, instead of indenting inside it, which drew the indentation as line breaks and spaces (#3019).
- The agent permission window names MCP tools readably, keeps every answer in one row, and shows a tool's input as labelled fields (#3025).
- Icon buttons for layout flow, text resizing, and stroke caps and joins show their tooltips on keyboard focus too (#3035).
- HTML import takes the corner radius a page draws when a stylesheet rule overrides the one in an element's `style` attribute (#3037).
- Exported components keep a variant's corners when it has four radii and the resting one has a single radius, or the other way round (#3037).
- Font axes such as weight and optical size, along with icon, gradient, image, font access and chat attachment text that stayed in English, follow the chosen interface language (#3042).
- Paths from Figma with a round or square cap on one end draw and export to SVG with it (#2975).
- Open dashed paths whose ends have round or square caps of their own keep their dashes flat and cap only those ends, as in Figma (#2975).
- Exported images no longer cut the corners off square caps on diagonal paths (#2975).
- Translucent lines and paths with caps or arrowheads draw as one shape, on the canvas and in SVG export, without a darker overlap where the line meets a cap or head, and dashes stop short of a triangle head, as in Figma (#2975, #3066).
- Dashed paths space their dashes along each segment as Figma does, on the canvas and in SVG export (#3066).
- Dash patterns with a length of zero, or an odd number of lengths, dash as they do in Figma: `0, 10` dashes as `10` (#3066).
- HTML export animates the solid fill and stroke of a vector with arrowheads, end caps, or a saved stroke outline, which stayed still before (#3066).
- Layers in groups and booleans follow their constraints when auto layout fills or stretches their frame, as in Figma (#2997).
- Switching pages or selecting a layer clears the ruler guide selection, and a page switch drops a guide drag in progress, so neither Delete nor a release changes a guide on the page left behind (#3047).
- Escape cancels a drag on a number field and restores its starting value, keeping the selection (#3048).
- Cancelling a number field on layers with different values puts each layer back instead of setting them all to 0 (#3048).
- Dragging one side's stroke weight is one undo step (#3048).
- The desktop app no longer cuts off a model that takes longer than 30 seconds to start or continue its reply, as local and reasoning models do with a large prompt (#3057).
- A stroke on text follows its letters, inside, outside, or centred on them, instead of drawing a rectangle around the text box, and stays with the letters after imported text is edited (#3058).
- Save As suggests the document's name instead of "Untitled" (#3063).
- A layer the AI chat links to right after a parenthesis, quote, or other punctuation shows as a chip instead of raw text (#3065).
- Long paths and other unbroken words wrap inside the messages you send in the AI chat (#3065).
- Text in square or curly brackets and words such as `:hover` no longer lose their brackets or disappear in AI chat replies, chat notifications, and comments (#3065).
- Opening a `.fig` that an earlier version saved with an instance of a component missing from the file no longer fails (#3067).
- Saving a `.fig` keeps which library component an instance shows, or swaps a nested instance to, when the file does not hold that component (#3067).
- Retyping a text setting's current value, such as `2.50` over `2.5`, no longer adds an undo step that resets it (#3070).
- Several CLI commands writing the same `.fig` at once, as agents working in parallel do, keep every edit instead of only the last one saved; a command also refuses to save over a change another program made while it ran (#3074).
- Home no longer stays blank, with its Design, Board, and Slides buttons disabled, after a Cloud session ends while Recent files lists Cloud files (#3077).
- Disconnecting a Cloud server in Settings also ends the session of an account that waits for approval, new terms, or a second step, or was closed (#3077).
- Disconnecting a Cloud server in Settings no longer waits forever for a server that doesn’t answer, and says when your session there may still be active (#3077).

### Performance

- Opening a large `.fig` no longer stalls the editor afterwards while its Home cover is drawn: the cover is made from the canvas tiles already rendered (#2635).
- Matching shaped text to canvas lines no longer scans long paragraphs repeatedly (#2706).
- Raster exports of small selections skip unrelated layer branches while preserving paint order (#2715).
- Large Figma pages load their remaining layers faster after some components have already been opened (#2717).
- ZIP exports pack faster, storing images, PDFs, and documents as they are instead of compressing them again (#2723).
- Opening a large page from a `.fig` file takes less CPU time in the reader, which no longer compares the fields of layers it has just created (#2736).
- The first render of a page with tens of thousands of layers no longer stalls for minutes while tile pictures are recorded (#2754).
- Opening a large page from a .fig file spends less time on the main thread creating its layers (#2760).
- Switching to a large page that came from a .fig file lays it out faster, laying each frame with a saved hug size out once instead of once per frame around it (#2764).
- The macOS desktop app draws the canvas at the display's full refresh rate, up to 120 fps on ProMotion displays, instead of 60 fps (#2827).
- Text frees the paragraph it checked its fonts with once the check passes, so large texts no longer hold two shaped copies against the text budget (#2868).
- Rendering design JSX, as an agent does, lays out only the new layers and the auto layouts around them instead of their whole page, and a render of many new layers in one frame redraws that frame instead of the whole page (#2869).
- Saving `.fig` files and copying layers for Figma encode the document several times faster (#2903).
- Switching to a page of a `.fig` file that has not loaded yet is faster, most of all for small pages (#2904).
- Large `.fig` files load each page in about the same time however many pages are already open, instead of slowing down as more load (#2909).
- Opening a page with progressive blurs or glass stalls less: the editor prepares only the effects the page uses, each once (#2910).
- Opening a `.fig` holds its images once, as part of the file's bytes, instead of copying each image, so files with many images open with much less memory (#2922).
- Previewing or exporting an animation that resizes shapes no longer copies and lays out the frames around them on every frame, unless the resize can move other layers (#2938).
- Open files with many instances use less memory: each override is recorded once instead of on every enclosing instance, about a fifth of a large design kit's memory (#2564).
- Motion Preview skips unrelated layout work and unchanged overlay repaints during playback (#2960).
- HTML export with images and animations as files, and the Code panel's HTML, are about three times faster on pages with many images (#2968).
- Opening or editing a page full of blurs and images holds up the window far less while the minimap is drawn (#2987).
- Panning and zooming over pages full of blurs and images is smoother: areas that take long to draw stay blurry until the view rests instead of stopping it (#2987).
- Dragging the playhead on the Motion timeline stays smooth on frames with hundreds of animated layers (#2991).
- Pages full of blurs, shadows, and blend modes open much faster the first time, most of all in Safari and the macOS app (#2994).
- Saving edits to many layers with shared styles in a `.fig` file is faster (#2974).
- Zooming and panning no longer freeze while the graphics card prepares new effects; the canvas keeps showing what it had until the sharper version is ready (#3073).
- Saving a `.fig` file in full no longer takes minutes when it holds many deleted components (#3078).
- A shared document's room is about a third of its former size, and peers load it in under half the time (#2829).

### Security

- Exported HTML keeps layers' font names inside its stylesheet, so a font name can no longer add CSS or run a script in the page (#2967).
- Cloud makes no account from a GitHub sign-in whose email address GitHub has not verified, and an account that never verified its address gets nothing from an approval or the admin command (GHSA-qw3w-xvpc-m62x).
- In Cloud, someone whose access to a document is removed while they are joining it can no longer enter its live room (#3070).

## 0.18.0 — 2026-12-06

OpenPencil 0.18 opens, edits, presents, and saves Figma Slides decks, with a presenter's window, controls that stay live on a slide, and PDF, PowerPoint, and self-presenting HTML export. Figma Motion timelines open and save, are edited under the canvas, and export as CSS keyframes and the Motion library for Vue and React. Specs put Markdown design docs on the canvas, with live component instances and variables, edited as Markdown in the Code tab and drawn in your own docs through Comark. It opens Sketch documents and adds shader effects and mesh gradients, easing and timing variables, Display P3 documents, richer typography and checklists, libraries on OpenPencil Cloud with a generated shadcn/ui kit, embedding of the editor and of shared documents, and Cloud's MCP server for ChatGPT, Claude, and Grok, with or without an account. Generated Vue and React code uses a design's own components, with Tailwind or Tailwind Variants. On macOS and Windows the tab bar is the title bar, the editor speaks Korean, opening `.fig` files is about 30% faster in less memory, and coding agents on desktop ask before running a tool that is not OpenPencil's. If you installed a 0.18.0 beta from the `.deb` or `.rpm` package, remove it before installing 0.18.0, since Linux package managers rank the betas above the release.

### Breaking changes

- `@open-pencil/scene-graph` names a color profile `ColorProfile`, replacing `DocumentColorSpace` and the Vue SDK's `PresentationColorSpace`, and converts colors with `convertColor(color, from, to, gamut)` and `colorToProfileCSS(color, from, to)` from `@open-pencil/scene-graph/color`, which take both profiles; `colorToDisplayCSS`, `resolveRGBAForPreview`, `resolveOkHCLForPreview`, `resolveNodeFillColor`, `resolveNodeStrokeColor`, `getDefaultRenderColorSpace`, `ColorPreviewOptions`, and `RenderColorSpace` are removed. `SkiaRenderer.resolveFillColor` and `resolveStrokeColor` are removed too: a stored color draws as `toExtendedSRGB(normalizeColor(color), graph.documentColorSpace)` from `@open-pencil/scene-graph/color` (#2234).
- The Vue SDK reads messages with `useMessages(namespace)` and locale state with `useLocale()`, both from `@open-pencil/vue/i18n`; `useI18n()`, the `use*Messages()` composables, and the per-catalog stores such as `panelMessages` are removed, and code outside components uses `messageStores`. A namespace is named by its catalog's path, so `cloud`, `cloudPortal`, `designCheck`, `variables`, and `variableTypes` are now `cloud/editor`, `cloud/portal`, `design-check`, `variables/panel`, and `variables/types`, and the picker, library, behaviour, and Cloud console messages moved out of `panels` and `cloud/portal` into namespaces of their own, such as `panels/pickers` and `cloud/portal/tokens`.
- `@open-pencil/cloud/contract` no longer exports the room protocol: import `COLLAB_ACTIONS`, `MAX_COLLAB_MESSAGE_BYTES`, `RELAY_SERVER_PEER`, `encodeSyncReply`, and `decodeRoomUpdate` from `@open-pencil/collab`.
- `@open-pencil/cloud/server` replaces `shouldPreventIndexing` and `withIndexingPolicy` with `preventIndexing(policy)`, a Hono middleware.
- `@open-pencil/cloud/server` serves the Cloud API from an oRPC contract: mount `createCloudAPIRouter` and `createPublicCloudAPIRouter` for the API, which no longer compose from the route factories for documents, versions, comments, sharing, collaboration tickets, reports, workspaces, community data, services and billing tokens; those give way to `create…Procedures`, served by the routers, and `create…RateLimits`, which only budget requests. `CloudAPI`, `PublicCloudAPI`, `CloudAdminRoutes`, and `adminErrorStatus` are gone, and `staticEntitlementsSchema` and `setAccountEntitlementsSchema` move to `@open-pencil/cloud/contract`.
- `@open-pencil/cloud/contract` describes the services and billing APIs as `servicesContract` and `billingContract` in place of `CloudServicesAPI`, `CloudServicesSchema`, `CloudBillingAPI`, and `CloudBillingSchema`; `@open-pencil/cloud/client` drops `CloudRequestOptions.onDiagnostic` and `CloudClientDiagnostic`.
- `isLogicalTextAlignStart` and `isLogicalTextAlignEnd` are removed from `@open-pencil/scene-graph/text/direction`.
- `findSharedStyle` is removed from `@open-pencil/scene-graph/shared-styles`; use `graph.getSharedStyleNode(id, type)`, which finds the style through an index instead of walking the document (#2362).
- `@open-pencil/core/layout` no longer exports `flowChildren`: import it from `@open-pencil/scene-graph/layout`, where it takes the graph first, `flowChildren(graph, frame)`, and leaves out booleans with no operands as Figma does (#2374).
- `createInternalRoutes` from `@open-pencil/cloud/server` takes `{ serviceToken, usageToken }` instead of the service token alone; pass `{ serviceToken }` to keep the internal API as it was (#2383).
- CLI `tree`, `find`, `query`, `node`, `pages`, and `analyze` commands run the same tools as MCP: `--json` prints the tool's result, a file is read on its first page and the app on its current page unless `--page` or `--page-id` names another, and `tree --depth 1` prints the top level only. `find`, `query`, and `analyze` no longer search every page by default, and `pages` no longer counts nodes.
- Exporting from the running app without `--node` or `--page` exports the active document's first page instead of the selection.
- `LayerNode.modeIds` in `@open-pencil/vue` is replaced by `LayerNode.variableModes`, which maps each collection id to the mode the layer sets in it, since library copies of one collection share mode ids (#2276).
- `@open-pencil/core/vector` no longer exports `computeAccurateBounds` and `cubicExtrema`: import them from `@open-pencil/scene-graph/geometry` (#2281).
- `openpencil.setTextMarkdown` and `markdownText` from `@open-pencil/core/text` now return promises, as Markdown is read with Comark; await them. `readMarkdown(sources)` reads several sources ahead for code that writes them into texts synchronously (#2532).
- `setHTMLEngineLocator` is imported from `@open-pencil/html-engine/styles`, the entry browser bundles take, rather than the package root (#2534).
- `@open-pencil/scene-graph/geometry` no longer exports the blur helpers `blurSigma`, `blurReach`, `kernelReach`, `shadowReach`, `drawnBlurRadius`, `widestBlurRadius`, and `blurRadiusForSigma`: import them from `@open-pencil/scene-graph/blur` (#2573).
- `@open-pencil/vue` drops `controls/variable-binding`, `controls/color-variable-binding`, and `controls/number-variable-binding`: bind variables with the providers in `@open-pencil/vue/controls/binding-provider` (`useColorBindingProvider`, `useNumberBindingProvider`), which also exports `NumberBindingPath`, and `useFillControls()` returns only `defaultFill` (#2573).
- `Editor.commitRotation` is removed: turn layers with `rotateNodes`, `turnNodes` or `updateNodeWithUndo`, which record the layout the turn triggers so undo puts back every layer it moved or resized (#2603).
- `openpencil info --json`, `openpencil variables --json`, and `openpencil tokens --json` print the results of the `get_document_info`, `list_variables`, and `export_design_tokens` tools, the same as MCP: `info` lists each page with its ID, name, and layer count instead of a count keyed by page name, variables come as one list with their collections beside it, and a token stylesheet is `output` instead of `css`. The `@open-pencil/core/rpc` export is removed; import `AutomationDocumentSummary` from `@open-pencil/core/tools` (#2680).
- Undo steps are data instead of closures: `UndoEntry` from `@open-pencil/scene-graph/undo` holds `changes` instead of `forward` and `inverse`, `UndoManager` replays them through a required `apply` option, `apply`, `execute`, and `record` are gone, and each recorded step gets an `id` that `stateOf` now takes in place of the step. Core's `pushUndoEntry`, `pushUndoStep`, and `history:changed` use `EditorUndoEntry` and `EditorUndoStep`, `RecordEditOptions.restoresSelection` became `selection: 'restore'`, and `replaceGraph` clears the history (#2687).

### Added

- Open, edit, and save Figma Slides decks (`.deck`), keeping their sections, slide sizes, notes, skipped slides, and transitions, with Figma's slide methods in the plugin API.
- Edit Figma Slides decks: a filmstrip with sections, Slide and Grid views, slides you add with Shift+S, duplicate, skip, and drag into place or into new sections, speaker notes under the slide, one slide size for the deck, and PDF and PowerPoint export in the deck's order. New slides start a deck from Home.
- Present Figma Slides decks full screen, from the current slide or the start, with Figma's slide transitions and layer animations that play click by click, and controls on the slides that stay live. A presenter's window shows the speaker notes, the next slide, the build step, a clock, and a timer, and moves the deck.
- Animate decks from an Animate tab: set a slide's transition with its style, direction, duration, easing, and timing, and make layers fade or slide in or out on a click or after the step before. Transition and animation durations and easings can follow timing and easing variables, kept in the `.deck` file.
- Give agents tools to outline a deck and to create and move slides, set their notes, skipping, and transitions, and animate their layers. They are listed only while a deck is open, so agents working on designs and boards carry none of them, and `list_documents` reports each document's kind.
- Open `.jam` and `.deck` files from `?file=` web links, as `.fig` and `.pen` files open.
- Add "Lumen 2 launch" to the community gallery: an example deck that presents the tour’s music player, with a live shader cover, working controls on the slides, light and dark modes from one Theme, builds, transitions, and speaker notes.
- `create_document` can make a board or a slide deck with `kind` over MCP, the paired Cloud connection, and `open-pencil documents create`; locally, a `.jam` or `.deck` path also picks the kind (#2506).
- Presenting a frame plays its timeline: its layers move, turn, scale, fade, and change colour, size, corners, spacing, and shadows as their keyframes say (#2517).
- Presenting plays Figma's position, scale, rotation, size, and opacity motion presets as Figma plays them, and auto layouts lay their children out again as their size, padding, and spacing animate (#2520).
- Presenting plays Figma's path and text stagger motion presets: strokes draw, erase, and travel, and text moves, turns, scales, fades, and blurs in by character, word, line, or paragraph (#2537).
- HTML export plays slide builds: layers fade or slide in and out as on the presenter, the first step as the slide appears and each later one on a click on the slide or →, Space, or Enter. Slide transitions are not exported yet (#2594).
- A deck exported whole as a standalone HTML page presents it: one slide at a time fitted to the window, builds and slide transitions played as on the presenter, with clicks and the arrow keys to step through and the slide in the address (#2596).
- Live controls on a presented slide play the slide's Motion timeline with the canvas around them, staying operable (#2610).
- Layers keep the keyframes of Figma Motion through opening, saving, and copying `.fig` files, frames keep how their timeline plays, and layers keep the Figma motion presets they apply through a save (#2517).
- The Figma plugin API reads and writes keyframe tracks and timelines with `manualKeyframeTracks`, `animations`, `timelines`, `applyManualKeyframeTrack`, `removeManualKeyframeTrack`, and `setTimelineDuration` (#2517).
- Motion presets added or changed in OpenPencil play in Figma after copying or saving, with their settings shown in Figma's Motion panel (#2537).
- The Figma plugin API applies and reads Figma's motion presets with `animationStyles`, `applyAnimationStyle`, `removeAnimationStyle`, and `figma.motion.figmaAnimationStyles` (#2537).
- Frames' Motion timelines can be edited: the Motion tab opens a timeline under the canvas to scrub and play a frame's animation, retime keyframes, move and trim presets, and edit easing, and fields changed in the tab, layers moved on the canvas, and single layers without children resized or turned there are keyed at the playhead, as in Figma's Motion mode (#2565).
- HTML and Tailwind export play a frame's Motion timeline as CSS keyframes: layers' keyframes and presets move, turn, scale, fade, and change their fields as on the canvas, and a vector's fill and stroke, path trims, and text staggers animate piece by piece. 3D fields are not exported yet (#2582, #2610).
- Design JSX writes and reads Motion: any element takes `keyframes` and `presets`, and a frame takes `timeline`, which JSX export writes back (#2582).
- React and Vue component export play layers' Motion timelines with the Motion library: `motion/react` in React and `motion-v` in Vue, looping with the timeline, with path trims and text staggers, and springs eased between keyframes with an exact easing function (#2585, #2610, #2625).
- Preview plays every frame's Motion timeline on the page, with a button to pause and play them; Reset plays them from the start (#2631).
- Specs are Markdown documents on the canvas: press D to place one, type into its blocks in place and move between them from the keyboard (Enter, Backspace, arrows, Tab to nest list items, a `/` menu that inserts blocks, dividers, and component instances, Figma's shorthand such as `##`, `-`, `[]`, and `>`, and inline `**bold**`, `*italic*`, `~~strike~~`, and `` `code` `` as they are typed, or from the Design panel's Block and Text formatting controls), show real component instances with `::instance{component="Button"}` blocks, which are edited as any instance, their Markdown following, and show variables with `:token{name="color/primary"}`, whose value follows the variable, and a collection as a table by mode with `::tokens{collection="Colors"}`. A spec's Markdown stays its source, edited live in the Code tab, which highlights it, its fenced code included, numbers its lines, completes its blocks, components, tokens, and code languages, and makes what is typed there one undo step: it opens, drops, places, and exports as a `.md` file, copies from Copy/Paste as, pastes into and from Figma Specs as blocks, and agents read and edit it with the `create_spec`, `get_spec`, `edit_spec`, and `set_spec` tools. A spec also exports as a Spec bundle (`.spec.json`) with its token values and instance images, which the new `@open-pencil/comark` package renders with any Comark renderer, and Comark Markdown can show a document's components, tokens, specs, and live canvases straight from its file, drawn when a site builds by `openPencil()` from `@open-pencil/cli/comark`, the canvases with the Vue SDK's new read-only `DocumentCanvas`. Comments pinned to a spec stay on their block, and people typing into one block at once keep each other's words (#2515).
- Documents shared by link and community gallery documents can be embedded in other sites with an iframe: **Copy embed code** in Share gives the frame, which shows the document read-only and never uses the visitor's account; a shared document keeps up with edits as they happen, and a community document shows its latest version or the one its address names. Hosted Cloud allows embeds from any site; self-hosted servers turn them on under `[deployment.embedding]`, optionally limited to listed origins.
- A page that frames the web app can open a document in it, hear when it is edited, and keep the file each time it is saved, after naming its origin with `?embedder=`; Cloud embeds say when their document shows through the same messages, and `@open-pencil/embed` connects a page to either.
- Text in layers pasted from Sketch, and in Sketch files that do not embed their fonts, uses the installed, local, or bundled font its PostScript name names instead of a substitute (#2570).
- Sketch documents in file format 121 and later open in OpenPencil: layers, symbols and their instances with overrides, symbols from libraries, shared layer and text styles, and colour variables come across; older files ask to be saved again in a current Sketch (#2535).
- Sketch documents keep Smart Layout and Sketch 2025 stacks as auto layout wherever auto layout places every layer as Sketch does, and instances grow and shrink with the text their overrides change (#2556).
- The desktop app on macOS pastes layers copied in Sketch as layers, with the symbols, shared styles, and colour variables they use (#2567).
- Edit a shader's color stops, such as a mesh or linear gradient's palette, with the gradient editor instead of the preset's JSON.
- Mesh gradient fills: colors at the points of a grid, edited in the fill picker's Mesh tab and by dragging points and handles on the canvas; pen.dev mesh gradients now import, and Figma shows a still of each mesh (#2492, #2502).
- Draw a layer and its children through a Shader effect, a filter from the `shaders` library such as a distortion, a blur, or a colour adjustment, from the Effects section. The canvas, DOM/CSS exports, and preview show the frame the filter last drew, and `.fig` files and the Figma clipboard keep that frame for Figma and the effect for OpenPencil (#2482).
- Drag a shader's points, sizes, and angles on the canvas while its controls are open (#2482).
- Plugin API scripts list and import shaders with `figma.listAvailableShaders()` and `figma.importShaderById()`, and read and set `SHADER` paints and effects: OpenPencil's own as `openpencil.<Type>`, and Figma's shaders a document holds by their Figma ids, with Figma's validation messages (#2482).
- Libraries on OpenPencil Cloud: a workspace's documents can be published as libraries, which anyone in the workspace can use from **Manage libraries → Workspace** and only the document's editors can publish, each version kept in the document's history (#2500).
- Use a library's styles and variables on their own: the style and variable pickers list those of the file's libraries under each library's name and bring one in when chosen, library updates bring them up to date, and opening a file says when its libraries have updates, with Review to see them (#2519).
- Manage libraries lists the OpenPencil Cloud gallery's libraries, starting with shadcn/ui, under **Community**: any file can use them read-only, without signing in, and take their updates as the gallery publishes new versions (#2523).
- The OpenPencil Cloud gallery shows each file's license and credits the projects it is made from, Manage libraries shows each community library's license, and the shadcn/ui kit's cover credits shadcn/ui, Radix Primitives, Lucide, and Geist with their licenses; links to the kit's gallery page preview a picture of its components (#2528).
- `fetchCommunityExample(serverURL, name)` from `@open-pencil/cloud/client` fetches a document of a Cloud server's community gallery by its name, as the version named for a release when there is one, as `fetchCommunityTour` fetches the tour.
- Cloud's community gallery serves its documents' files and images to any page at `/api/community/:documentId/objects`, and `fetchCommunityTour` and `fetchCommunityExample` from `@open-pencil/cloud/client` download through it, so they work from any origin, such as a local development server.
- Cloud's community pages show their files to search engines and link previews without running a script, each with the description its editors set, structured data, a sitemap, and preview images crawlers may fetch (#2314, #2335).
- Cloud's community gallery and link previews show a sharp 1920 × 960 cover of each file: the frame set as its thumbnail, or the top of its page (#2380).
- Choose a document's color profile, sRGB or Display P3, in the Design panel's Document section with nothing selected: assign it to keep color values, or convert to keep colors, as in Figma (#2244).
- Easing and timing variables, as in Figma: open, edit and save them in `.fig` files and through the Figma plugin API, edit timings in milliseconds and easings in an editor with Figma's curve and spring presets, draggable handles and spring physics. Timings export as CSS times and design token `duration`; curves as CSS timing functions, Tailwind `--ease-*` tokens and design token `cubicBezier`. Springs have no CSS or design token form and are left out of both, and holds out of design tokens. Easing fields name a custom curve "Custom bezier" or "Custom spring", and the easing editor shows its numbers (#2326).
- Component behaviours can ease into each state: a duration and an easing in the Behaviour section, each its own value or a timing or easing variable, played in preview in the modes each instance is in (and not while motion is turned off), and exported with Vue, React and Storybook components as CSS transitions that use the variables' tokens. Springs export as CSS `linear()` (#2329).
- Scripts bind a text style's font, size, spacing, and paragraph fields to variables with `TextStyle.setBoundVariable` and read them from `boundVariables`, as in Figma; texts using the style follow the variables in their own modes (#2384).
- The Typography section edits underline and strikethrough style, thickness, offset, colour, and ink skipping, plus vertical trim and links (<kbd>⌘</kbd><kbd>K</kbd> while editing text). More features lists the font's own OpenType features, such as stylistic sets and number styles (#2398).
- Small caps and forced small caps render from the font's own small capitals. You can set them in the Case menu for fonts that have them, and they carry through `.fig` files, the plugin API, and HTML/CSS (#2398).
- Text can be a checklist: a box drawn where a bullet goes, ticked with a click and kept in `.fig` files as Figma stores checklist lines. Typography offers Checklist beside bulleted and numbered lists; on boards, typing `[ ] `, `- `, or `1. ` at the start of a line starts a checklist, bulleted, or numbered list, and the text toolbar has a checklist toggle. Spec to-do items use it, HTML exports and imports checklists as task lists, and design JSX writes `list="checklist"` (#2553).
- `openpencil import --variables` imports a page's CSS custom properties as variables and binds the layers that use them, with a mode per theme from `--modes`, which gives each mode's root attributes, such as a `dark` class.
- `openpencil import --components` makes components, component sets, and text, boolean, and slot properties of the elements a page marks with `data-op-*` attributes.
- Imported HTML shows elements in hover, active, and focus states marked with `data-force-state`, and the HTML engine matches `:has()`.
- HTML import binds padding, gaps, fixed sizes and radii written as `calc()` over custom properties, such as Tailwind's `calc(var(--spacing) * 4)`, to formula variables that keep computing from the variables they name (#2394).
- HTML import makes components a page marks with Reka UI element names, such as `data-op-reka="Switch.Root"` and `Switch.Thumb`, behave as those controls in preview and code export, with their values bound by `data-op-behaviour` (#2396).
- HTML import makes an element marked `data-op-instance` (and `data-op-variant` for a set) an instance of that component, with its text as overrides, where it draws what the component draws (#2405).
- HTML import makes the instances of a control a page marks inside a radio group or toggle group that group's items, and lays out a `display: contents` element's children as its parent's, as CSS does (#2435).
- HTML import holds tab panels written under `Tabs.Root` in its panels slot, and hides a layer the page marks `data-op-hidden` without leaving room for it, so a closed panel is there for preview to show (#2457).
- SVG import applies the SVG's own `<style>` sheets, as Illustrator and many icon sets export them, so their fills, strokes, gradient stops' colors and opacity, visibility, and text styles come through in SVG files, paste, `import_svg`, and `figma.createNodeFromSvg` (#2534, #2621).
- Popover, tooltip, hover card, dropdown menu, select, and dialog behaviours: preview opens their content from the trigger and closes it on Escape or a click outside, a select shows the item chosen in it, a dialog dims its frame, and exported Vue and React components use Reka UI's and Radix's overlays, with menu and select items, labels, separators, and groups (set as a layer's Role in the Behaviour section, by scripts, or by the `set_listing_role` tool, and read back by `get_behaviour`), a dialog's title and description, focus returning to the trigger button, and Storybook play functions that open and close them; an overlay's content, with the items and controls in it, needs drawing only in its Open variant (#2563, #2593).
- Design JSX writes an instance whose nested instance was swapped to another component as an `'Icon:component': 'Heart'` override, and `<Instance overrides>` applies one, instead of exporting the instance as the frame it draws (#2577).
- The AI chat comes with a built-in `design-to-code` skill that it loads when asked to turn a design into frontend code; switch it off or replace it with your own in Settings → Skills (#2599).
- AI agents and the CLI generate layers as Vue or React components or HTML, as the Code panel does: MCP and AI chat get an `export_code` tool, `openpencil export` takes `-f vue` and `-f react`, and the design-to-code skill starts from the generated files (#2664).
- Vue and React components can be exported styled with Tailwind Variants: one `tv()` call with a slot per layer, each variant prop's values under `variants`, and looks drawn for several props under `compoundVariants`, from the Code panel's `tv()` option, `--css tailwind-variants` in `export -f vue|react` and Storybook export, or the `export_code` tool (#2666).
- Generated Vue and React components take their instance-swap properties as slots, falling back to what the design draws, and an instance that swaps in another component passes it as that slot's content (#2683).
- Cloud lets people connect apps to one workspace over OAuth 2.1, with apps that register themselves, an approval page, read or read-and-write access, and a Connected apps page to disconnect them; servers turn it on with the `[oauth]` table.
- Cloud access tokens are read only or read and write; tokens made before keep full access.
- `@open-pencil/collab` opens collaboration rooms for any host: `openCollabRoom` keeps a room's document in step with an editor over a transport, and `@open-pencil/cloud/client` joins Cloud rooms with `createCloudRelayJoin` and `cloudTicketRelayJoin`.
- `npx -y @open-pencil/mcp` starts the MCP server, and each stable release is listed in the official MCP Registry as `dev.openpencil/mcp`.
- `@open-pencil/cloud/contract` exports the Cloud API as oRPC contracts (`cloudAPIContract`, `publicCloudAPIContract`, `adminContract`, `internalContract`), so a client or service can call Cloud with routes, answers, and error codes checked against the same Valibot schemas the server uses.
- Cloud serves MCP at `/mcp` where connected apps are on, so ChatGPT, Claude, Grok, and other MCP clients can manage a workspace's documents and run OpenPencil's design tools on a document you have open, with their edits shown live as yours; apps can also connect with a client ID metadata document instead of registering.
- On Cloud servers that allow it, a coding agent such as Claude Code can design in OpenPencil in your browser without an account: add the server's `/mcp` address to the agent, sign in from it, and choose Use without an account. Agents that can't sign in get a token from Settings → MCP → Agent in this browser.
- `@open-pencil/cloud/client` exports `createContractClient`, so a service can call a Cloud API by its contract, such as `internalContract`, with answers checked against it and refusals read as the service chooses.
- Settings › MCP sets the port the desktop app's MCP server listens on, and `OPENPENCIL_MCP_PORT` overrides it. A server on another port than 7600 keeps its own socket and discovery file, so it runs beside one on 7600, and the CLI and the stdio server reach it through `OPENPENCIL_MCP_PORT` (#2504).
- Cloud servers answer `get_authoring_reference` and `get_codegen_prompt` like the local MCP server, so an agent connected to Cloud writes JSX that `render` accepts without the OpenPencil skill installed (#2607).
- An empty AI chat offers example requests in your language, chosen for the document, which fill the message field when picked; Settings → Models → Chat → Example requests turns them off (#2609).
- The official MCP Registry entry `dev.openpencil/mcp` also lists Cloud's hosted MCP server, `https://cloud.openpencil.dev/mcp` (#2647).
- Guided setup can give the Vision role to a coding agent that reads images, such as Claude Code or Codex, including the agent already chosen as the Design agent, instead of offering only API models (#2677).
- MCP gets `get_document_info`, which summarizes the whole document, and `get_font_status` can report every page with `scope: "document"`. `list_variables` takes a collection filter and gives each variable's value as text (#2680).
- With an OpenPencil Cloud model whose plan includes them, the AI chat can generate an image into a placeholder, in the aspect ratio closest to the layer's, and draw illustrations, icons, and logos as editable vector layers, charged to the workspace's credits (#2682).
- Right-click a frame, section, component, or slide and choose Set as thumbnail to make it the file's thumbnail, as in Figma; Restore default thumbnail goes back to the cover page (#2366).
- A minimap in the corner of the canvas shows the whole page: click it to jump, drag its rectangle to pan, scroll to zoom, and double-click to zoom to fit. Hide it from its right-click menu or View › Minimap (#2452).
- The editor, app notifications, and Cloud emails are available in Korean, chosen from the Language menu or picked automatically for a Korean browser or system locale (#2560).
- Settings offers a System accent color that follows the desktop's accent and updates when it changes, on macOS, Windows, and Linux desktops that set one, such as GNOME 47 and later and KDE Plasma 6 (#2661).
- When the system runs short of memory, the desktop app gives back what it can rebuild, such as thumbnails and the tabs kept ready besides the one in front; on Windows the app’s webview also uses less memory while its window is minimized (#2694).
- In Chrome and Edge, unsaved work in a page the browser discarded in the background reopens when you return to it, instead of waiting on Home as after a crash (#2694).
- A document's tab shows its AI agent: a pulsing sparkle while it works, and a badge when it finishes or fails in the background or waits on a permission question (#2729).
- Agents working in a background tab frame their result, so switching back shows it (#2729).
- The CLI draws documents with the fonts installed on its machine, as the desktop app does; `OPENPENCIL_FONT_DIRS` chooses the folders it reads.
- `@open-pencil/oxlint-plugin` has `@open-pencil/runtime/no-implicit-locale`, on in the recommended configuration, which rejects `localeCompare`, `toLocale*Case`, `toLocale*String`, and `Intl` constructors called without a locale; `@open-pencil/std/strings` has `compareCodeUnits` and `searchFold` (#2696).
- Elbow connectors route around layers between their ends, through the gaps between them or round them, and keep their usual route when nothing is in the way (#2544).

### Changed

- The official Cloud editor no longer asks people to install the desktop beta, now that the stable release works with Cloud.
- The web app at app.openpencil.dev says OpenPencil is moving to cloud.openpencil.dev, with the date the address starts redirecting there, and opens the same page there; files kept in that browser stay behind, so save them to Cloud or download them first.
- Shaders in preview show their still frame instead of playing when the system asks for reduced motion.
- The download page offers the nightly build in place of the beta, with links that stay current from night to night.
- `create_shape` makes text that fits its content when given no size, and text that wraps when given only a width, instead of requiring a fixed box; other shapes given no width or height are refused with the one to add.
- Settings → Cloud no longer offers the OpenPencil Cloud waitlist, now that Cloud is open; sign up at cloud.openpencil.dev instead.
- A progress bar behaviour no longer needs a Track slot: as in Reka UI and Radix, its root can be the track (#2397).
- A gradient stop's colour picker opens beside the fill picker with their bottom edges aligned, as in Figma.
- On macOS the tab bar is the window's title bar, with the traffic lights in a tab row as tall as Figma desktop's, which gives the canvas about 26 pt more height. Banners now open below the tab bar (#2443).
- On Windows the tab bar is the window's title bar too, ending in Windows-style minimize, maximize, and close buttons, with Windows 11's snap layouts on maximize (#2468).
- Layer names and mode badges that run past the layers panel's edge fade out there, and before the lock and visibility buttons, instead of being cut off (#2276).
- SVG import brings text in as Regular below weight 600 and as Bold from 600, as Figma does, instead of the nearest of nine weights; italic is kept, and inline SVG in HTML import keeps the weights the page gives it (#2511).
- A library's variables and collections are read-only in the variables dialog, as in Figma; change them in the library's file and publish again (#2519).
- Spring easings in slide transitions, prototype transitions, and CSS exports take the time Figma's springs take to settle (#2520).
- Markdown in `<Text markdown>`, Mermaid labels, and `set_text` with `markdown: true` is read with Comark, as specs and chat are: a task list shows its boxes, inline HTML such as `<b>` styles its words, and only `~~double~~` tildes strike through, as in GitHub Markdown (#2532).
- The Code tab writes generated HTML and components with Tailwind utilities by default; CSS stays one click away and is remembered (#2585).
- On phones, Home leads with a compact header and a row of Design, Board and Slides tiles, and the editor toolbar splits its tools into pages that fit the screen, with the Hand tool on the first, instead of scrolling sideways; in a browser, an empty Recent files list says its files come from a workspace rather than the desktop app (#2589).
- Saving an opened `.fig` document again writes the same bytes when nothing in it changed, instead of differing by the time of the save (#2591).
- The MCP server's `get_codegen_prompt` returns only the design-to-code guidelines, about a quarter of its former size, and the design JSX reference comes from the new `get_authoring_reference` tool (#2599).
- The agent skill loads a short entry file and reads its CLI, scripting, and MCP setup references only when a task needs them (#2599).
- AI replies use the chat's full width: the copy button now shows on hover in the reply's corner (#2609).
- Following an agent frames the frame it works on, at 100% or fitted to the frame's width and read from its top, and holds still while the agent stays in that frame, instead of centering the corner of its last edit at your current zoom (#2549).
- On Linux the tab bar is the title bar too, by default: it keeps the GTK theme's window frame, with its shadow, corners, and resize edges, draws the window buttons as the GTK theme does, where the system's layout puts them, and opens the app's menus from a button at the start of the tab bar; the system title bar stays available in Settings (#2468, #2646).
- The desktop app checks HTTPS certificates against the system trust store, so requests through a proxy or network that uses its own trusted certificate authority succeed (#2649).
- The interface follows the system's light or dark appearance by default, and Reset beside Theme in Settings returns to it; a theme you chose is kept (#2662).
- Generated Vue and React code uses the components a design's instances are, with their values as props, instead of copying their layers; with Tailwind, tokens from the theme are written as their utilities, such as `bg-primary` (#2670).
- The tab that + opens is called New tab and has its own icon, and Home has a Settings button at the foot of its sidebar (#2684).
- Switching back to a recent tab finds its panels as you left them: unsent comments, code that has not reached the canvas yet, open sections, and scroll positions. Settings › General › Tabs sets how many tabs stay ready this way. A number typed into a field is committed when you switch (#2686).

### Fixed

- A component library publishes when one of its components contains an instance of a variant.
- Text whose font is missing and that draws in a substitute face no longer loses descenders and overflowing lines at reduced opacity, with a blend mode or a layer blur, or in PNG export bounds (#2117).
- Soft light layers, fills, strokes and shadows blend as Figma draws them instead of too light on dark backdrops, and PDF export keeps them as soft light (#2134).
- Existing artwork stays visible while an agent's edit loads fonts for the text it added or changed (#2208).
- Saving an editable .fig layer no longer fails when drawing the file preview throws; the preview falls back to the 1×1 placeholder.
- Display P3 documents draw, blend, and export in their color profile, as in Figma: blend modes work on the document's P3 components on any screen, PNG, JPG, and WebP exports keep the P3 profile, swatches and the color picker show the document's P3 colors, and a saved Display P3 `.fig` file reopens in Display P3 (#2234).
- `.fig` export saves text that cannot be fully outlined, such as a character drawn by a fallback font, without its text layout, so Figma lays the text out itself instead of showing it blank.
- The CLI reads standard input for a `-` argument wherever it stands, so `openpencil tool call <tool> --args-file -` and `openpencil diff apply - <file>` take piped JSON and patches instead of failing with missing arguments.
- Variables deleted in Figma stay out of the variables panel, pickers, and the plugin API's local lists when a `.fig` file opens; layers bound to them still resolve them and mark them as deleted, and saving keeps them (#2261).
- `.fig` files with variables of a type OpenPencil does not model, such as PAINT, open instead of failing, and saving writes those variables back unchanged (#2261).
- Saving a `.fig` file keeps instances' slot content under the IDs Figma gave it, including content assigned to a slot the instance's variant does not show, and an edit inside slot content saves only the changed records instead of rewriting the file.
- The Linux AppImage starts its MCP server, coding agents, and their installers with the host's libraries, so host programs they run no longer fail on the AppImage's bundled ones.
- In a Display P3 document, colors that name their color space, such as `color(display-p3 …)` or `oklch()`, keep the color they name when given to the AI tools, design tokens, or design JSX, while sRGB syntaxes such as hex keep their values, as in Figma (#2272).
- Display P3 documents export their colors as they are: CSS, HTML, and JSX write `color(display-p3 …)` and blend gradients in Display P3, SVG writes P3 colors or the nearest sRGB ones when exported as sRGB, `exportAsync` follows `colorProfile`, design tokens record their color space, and PPTX, draw.io, and PDF bring colors inside sRGB instead of reading P3 values as sRGB; color contrast lint measures them in the document's profile (#2273).
- Material Symbols icons draw again when a document also names an icon outside the Material Symbols alphabet, such as `arrow-left`; that one name no longer makes Google refuse the whole font request.
- SVG export now writes mask layers and imported clip paths as SVG `<mask>` definitions instead of drawing the mask shape visibly over unclipped content.
- SVG export draws boolean operations as their combined shape, with their own paint, instead of painting their operands over a box.
- Design JSX export keeps the alpha of translucent sticky note colors, connector strokes, and icon colors instead of writing them opaque.
- Trackpad pinches on Linux zoom the canvas without resizing the side panels.
- Ctrl+mouse-wheel zoom on Linux moves in small steps, as on Windows, instead of jumping several times per notch, in the desktop app and in browsers.
- On desktop, a page whose site refuses the app's request, as bot protection does, is loaded in the app's built-in browser instead, which many such sites let through.
- Preview and exported code lay out as the canvas does: auto layout layers overflow instead of shrinking, a space-between layout ignores its gap, strokes left out of layout take no room, and automatic line heights match (#2333).
- Imported HTML keeps text as text under resets such as `* { border: 0 solid }`, underlines a link's flex items, moves layers by `translate: calc()`, and draws a focus ring around a box without a border as its outside stroke.
- Large Cloud documents no longer rewrite their whole saved room when someone leaves after a small change, and editors wait longer between attempts to rejoin a room that keeps failing (#2337).
- Columns and rows of a grid show their size in the Design panel, in fields wide enough to edit.
- Lists in any font and truncated right-to-left text keep their bullets, numbers, and ellipses when copied to Figma.
- Automatic text direction follows the first character with a strong direction, as the Unicode bidi algorithm does, so numbers, number signs, and marks before it no longer make text right to left.
- draw.io, HTML, and Tailwind JSX exports draw boolean operations as their combined shape.
- Large Cloud documents keep their live room working, instead of having it reset every time an editor rejoins or closed as overloaded while it grows (#2354, #2369).
- A shape's corner radius handles show as soon as it is drawn or resized at any zoom, not only at 100%.
- Right-to-left text aligned left or right stands at that side, as in Figma, on the canvas and in SVG and HTML exports; HTML import keeps a page's right-to-left direction and reads `text-align: start` and `end` in it.
- Fixed-width text placed directly on the canvas keeps its width and alignment in HTML export.
- Copy as text copies the text of the selected text layer instead of layer names.
- Preview lays out more designs as the canvas does: a top-level frame that hugs its content keeps its width, an empty hugging frame keeps its size, wrapped lines pack or spread as aligned, negative gaps overlap, outside and centred strokes take no room, and text keeps its min and max widths, line limit with ellipsis, and cap-height trim; exported code follows the same layout rules (#2360).
- Figma shader fills no longer draw as a dark veil, and their shader survives a .fig save and the Figma clipboard (#2361).
- Texts follow the variables their text style binds, in every mode and at an instance's scale; while the style is attached, a text's own binding of a field the style sets waits, as in Figma, and binding one on the whole text keeps the style (#2362).
- Auto layout rows aligned by baseline place text by its first baseline, as Figma does, instead of by its bottom edge; frames holding text align by that text and wrapped lines each by their own baseline (#2364).
- A text range's own gradient, image, or stacked fills now draw on the canvas as in Figma, once and in place of the layer's fills, with gradients spanning the layer (#2371).
- A `.fig` file with an empty boolean group no longer opens as a blank canvas (#2374).
- Saving a `.fig` no longer fails when an edited or newly loaded layer binds a library variable the file does not hold (#2375).
- SVG export keeps the opacity of gradient and image fills (#2377).
- Preview keeps grid rows and columns that hug their cells at their size in a larger grid, as the canvas does, instead of stretching them (#2378).
- Opening and saving `.fig` files keeps a text style's font style, font weight, paragraph spacing, and paragraph indent variable bindings (#2384).
- Underlines, strikethroughs, and keycap frames now draw in all the paints of a text range with its own fills, a range whose fills were all removed draws nothing after a .fig round trip, and SVG export writes a range's gradient across its layer (#2385).
- Opening a web page keeps text beside an absolutely positioned overlay, such as a card's stretched link, on the line it took instead of wrapping it over the text below, and shows a video's poster (#2387).
- A `.fig` file lists every local style it keeps, used by a layer or not, and leaves out the styles Figma deleted; a layer still on a deleted style opens detached with its values, as Figma shows it (#2388).
- Self-hosted Cloud stops at startup with a logged error when PostgreSQL does not answer within 10 seconds, instead of hanging silently without serving `/ready` (#2389).
- While editing text, a colour or number variable bound from the panel, and a text or colour style applied there, now change only the selected characters instead of the whole layer, and a text range's own fill keeps its colour variable through .fig files and the plugin API (#2390).
- FigJam shapes without a line show their inner lines, such as a database's rim, as gaps in the fill, and folders and multiple documents draw as FigJam draws them (#2391).
- A stroke of zero weight draws nothing and is left out of SVG exports, as in Figma, instead of a hairline (#2391).
- HTML import clips a box that hides its overflow on one axis, keeps fully round corners at an editable radius of 9999, and no longer makes empty frames for generated content that draws nothing (#2392).
- `.fig` files whose color styles reference another style, or themselves, no longer fail to open pages or take the other style's color (#1966).
- HTML import draws a text field's value, or its placeholder in the color the page's `::placeholder` gives it, instead of an empty box (#2403).
- FigJam documents draw their wavy bottom at a fixed height with rounded corners, as FigJam draws them, instead of a wave that grew with the page (#2408).
- A `.fig` saved from a CLI script keeps the layers the script did not touch where they were: changing only plugin data, names, or locks no longer lays the document out again, and instance text that overrides its component's opens at its own measured size instead of the component text's (#1654, #2409).
- Strokes with a pattern paint draw the pattern instead of a solid black line (#2413).
- Inside and outside text strokes from .fig files stay on their side of the letters (#2414).
- Text layers are named by their text and follow it until renamed, as in Figma, so layers the AI makes no longer all read "Text" (#2417).
- A gradient with three or more stops shows each stop's full hex value in the fill picker.
- SVG export draws gradient and image strokes, and text strokes, as the canvas does (#2423).
- Opening a large page full of images no longer fails with "The operation was timed out" while the canvas is still drawing it (#2424).
- Pattern fills opened from `.fig` files tile everything their source layer draws, children and strokes included, also when the source sits on Figma's internal canvas or the layer is exported alone (#2425).
- Layers with a blend mode inside a pass-through group or frame with opacity now blend with what is under the group, as Figma does (#2426).
- An instance created at another size than its component's scales the layers whose constraints scale, as resizing it afterwards does, instead of keeping them at the component's size.
- Installed fonts that name themselves only in Unicode-platform name records, or leave their Windows English names blank, load by their names in the browser.
- `openpencil export -f jpg` and `-f webp` against the running app write that format and honor `--quality`, instead of PNG data.
- `openpencil lint --fix` updates instances of the components a fix changes.
- Imported HTML lands on a page named after the file or web page in the CLI and MCP, as in the app.
- Text set at a weight above 900, such as 950, loads and is named as Black instead of Regular.
- The Code panel's Vue and React output draws icons from a set with the Iconify component instead of inlining their paths (#2438).
- Undoing a variable binding change no longer brings back other bindings the layer lost since (#2439).
- A text range bound to a library variable the `.fig` does not hold keeps its binding when the text is edited and saved (#2439).
- The desktop font picker marks the italic faces of installed fonts such as Inter and Avenir Next as italic (#2442).
- Documents with a library style or variable pasted more than once open again and save without the extra copies, and pasting a library style or variable the document already has reuses it (#2441).
- Recent files on Home and in Open Recent no longer list files that were deleted or moved, instead of showing the system error when one is opened (#2446).
- A pen path drawn over a frame goes into that frame, as other drawn layers do, instead of onto the page (#2447).
- Shift+A lays layers out in a column or a row by the gaps between them, as Figma does, so a column with one long text no longer becomes a row (#2447).
- The padding fields have names screen readers can read, such as "Horizontal padding" and "Top padding" (#2447).
- Renaming a page puts the cursor in its name field (#2447).
- Google fonts in Latin, Cyrillic, Greek, Vietnamese, and Arabic text download as Google's whole language files instead of files cut to the text, so the type settings panel offers every OpenType feature Google serves for them, such as EB Garamond's fractions and tabular figures; CJK and characters no language file holds still load cut to the text (#2450).
- An instance or frame stretched by auto layout now scales the vectors its constraints scale, as resizing it does, instead of drawing them at their old size (#2349).
- HTML import aligns flex items at the start or the end, as the page does, instead of stretching them or packing them at the start (#2457).
- HTML import keeps a flex item sized to its content, such as `width: fit-content`, at its own width instead of stretching it, and draws the text of a list that keeps its padding where the page does, with markers outside its lines in that padding (#2460).
- Typing a vector's width or height in the properties panel now scales its path with its box, as dragging a handle does.
- Cloud stops reconnecting an editor every few seconds to a shared document whose live room fails to open; the editor leaves the room and keeps saving the file (#2466).
- Boards no longer offer View → Rulers or Rulers in the zoom menu, which did nothing there (#2474).
- HTML import sets text in a web font the page splits into files by `unicode-range`, as Google Fonts and Fontsource serve subsets, in that font from whichever file holds each character, the same from one import to the next, rather than sometimes wider in a fallback font (#2480).
- Collaborators editing one Cloud document no longer give component instances a second copy of the layers a component gains, which made saving fail with "Ambiguous instance geometry address" (#2451).
- Saving a Cloud file that someone moved to Trash before its first save no longer fails over and over: its status says it is in Cloud Trash, and Try again saves it once restored.
- Pen points land on the half-pixel grid while Snap to pixel grid is on, and Shift holds the direction from the last point to 15° steps, as in Figma (#2486).
- Text and visibility bound to variables keep an instance's own mode when its main component is edited.
- HTML import draws translucent text, borders, and focus rings at their CSS alpha, rather than text at that alpha squared, such as a 50% gray at 25% (#2493).
- Tailwind export sets a font size, font family, or border, outline, stroke, or decoration width from a variable with the class Tailwind reads as that property, such as `text-(length:--text-sm)`, rather than as a color or a font weight (#2495).
- Token export writes a number an imported page's CSS keeps unitless, such as a line height of 1.5, without a unit, rather than in pixels (#2495).
- Live controls in Preview and presentations draw their text in the same Inter as the canvas on desktop systems with Inter installed, so text no longer changes width when a slide finishes its transition (#2501).
- HTML, Tailwind, and component export draw a stroke outside the edge or centered on it as box shadows, which take no room, rather than as a border that draws inside the box and moves its content (#2503).
- Exported code makes a frame with an absolutely positioned layer that layer's containing block, keeps a layer that fills a centered column up to its maximum width centered, and keeps text that stretches across its column stretched (#2503).
- Generated React and Vue accordions and preview use an item's header part, which design JSX writes as `Accordion.Header` or `Collapsible.Header` and HTML import reads from a marked header, as the heading its trigger is in, so the trigger fills the row as designed (#2503).
- Generated progress bars and sliders place their indicator and thumb from the value alone, rather than also from where the design draws them (#2503).
- HTML import makes an element holding only text that sets its own position, width, or alignment one text layer, rather than a frame around one, and leaves a property marked inside an instance to that instance's component (#2503).
- The desktop app's editor connects to the MCP server the app started, not to another one that holds port 7600, and Settings names a port another program holds (#2504).
- Tool cards show a command an agent runs as written, rather than title-casing it (#2504).
- A library component kept from an earlier revision draws the current version of a component published beside it, instead of an outdated copy (#2505).
- The Variables dialog imports a design tokens folder, so a CLI `tokens --format dtcg` export imports through its resolver (#1927).
- Library variable collections no longer count as local variables, show as hidden from publishing, come back from the plugin API's local variable calls, or accept plugin API edits, and mode pickers skip an empty library copy and number collections that share a name (#2275).
- A layer that sets variable modes shows one compact mode badge that keeps the layer name whole, with every mode on hover, and names each mode from its own collection (#2276).
- `.pen` components built on another component, such as a tab bar built on a tabs component, render with their own children and take overrides on them, and their uses are instances of them (#2278).
- `.pen` line and path layers that fill their card, such as sparklines in a metric card, draw at the card's width instead of collapsing to nothing (#2281).
- Documents stay open with their edits when following an agent changes pages during opening (#2325).
- Layers with a locked aspect ratio in a resized component instance from a `.fig` file keep their proportions and position (#2376).
- Boolean operations keep operands that have an image fill, and image-filled layers can be made into booleans, flattened, and outlined, as in Figma. Flatten keeps a layer's gradients and crops where they were on it (#2455).
- Boolean operations draw their fills with the fills' blend modes (#2458).
- Effects imported from Figma with a radius or offset bound to a multiple of a variable now follow variable mode changes and keep the binding when saved (#2459).
- Images scaled up past their own pixels stay sharp on the canvas and in exports, as in Figma (#2494).
- Ctrl/⌘-dragging a point in vector edit mode starts after a few screen pixels at any zoom, and its handles land on the half-pixel grid or line up with the path's other points, as in Figma (#2498).
- Library lists say "1 asset" instead of "1 assets" (#2509).
- ChatGPT sign-ins can be saved on Windows; they were too long for one Windows credential, and the failed save then paused access to every saved key (#2514).
- A large layer with a shadow no longer flashes blank for a moment when something inside it changes, such as text starting or stopping being edited (#2515).
- Opening or pasting a Figma file made with Figma Motion no longer fails with “Unsupported variable expression KEYFRAME” (#2517).
- A layer set to Fill keeps 1 px when its auto layout or grid parent has no room for it, as in Figma, so a Fill line squeezed to nothing fills its row again once the row widens (#2522).
- A layer in a grid keeps its minimum and maximum size, as in Figma (#2522).
- A Ctrl/⌘-click on a point in vector edit mode works like Figma's Bend click: it curves a sharp corner, and makes a point whose handles are all out a corner again, instead of always removing the handles (#2525).
- Deleting a main component that instances still use keeps it for them, as in Figma: the instances keep their contents, undo brings it back, and a `.fig` save writes it as Figma does, so Restore main component works there. Saving such a file to `.fig`, or opening one of its pages not shown yet, no longer fails (#2527).
- On desktop, Paste places pictures and SVG files copied in Finder, Explorer, or a file manager, menu Paste pastes text from other apps as text, and a paste that finds nothing usable says so instead of reporting blocked clipboard access (#2531).
- SVG import draws gradient stops in the colors their `style` attribute gives them, as Inkscape writes them, rather than black (#2534).
- The Open dialog lists draw.io's editable PNG and SVG exports, and in Chrome and Edge also draw.io, Mermaid, and Markdown files, which it hid unless all files were shown (#2535).
- A published component set's library thumbnail shows its default variant instead of every variant shrunk past reading (#2540).
- A nested instance swapped inside another, such as a tab shown selected in preview, keeps the text and other overrides its component set on it (#2541).
- A field bound to a formula variable shows its value instead of reading as unresolved (#2541).
- Manage libraries lists only the libraries published in this browser under Local, not those it keeps from Storage or a Cloud workspace to open offline (#2547).
- The Assets panel shows a library asset without a preview in a full-size tile, marks library assets with an icon before the name instead of a Library badge that cut long names short, and tells apart two enabled libraries with the same name (#2547).
- Uses of reusable `.pen` groups take their overrides and own children, and two uses of one group no longer share nested layers (#2552).
- Auto layout set to stack its first layer on top, as Figma's "first on top" and Sketch's stacks do, draws, exports, and takes clicks in that order (#2557).
- The missing fonts notice belongs to the document it lists fonts for, so it no longer stays on Home or other tabs once that document is closed or left (#2567).
- Layers set to a variable mode that is then deleted show their parent's mode again, with Auto in the mode picker, instead of an empty mode and unresolved colors, as in Figma (#2575).
- A vector in an instance that strokes differently from its component keeps its own stroke after the document is saved to `.fig` and reopened, instead of drawing the component's stroke outline (#2583).
- An ellipse's arc and a polygon's or star's points changed inside an instance stay changed when the component is edited and when the document is saved to `.fig`, as in Figma (#2584).
- Publishing only some changes to a library keeps its components in the library file's order, so the Assets panel no longer reorders them after an update (#2587).
- Pinch-zooming on iPhone and iPad no longer jumps, a one-finger pan with the Hand tool keeps gliding smoothly after release, and typing goes into a text layer just created with a tap (#2588).
- A `.fig` file opened with shaders whose frames it was saved without draws them on opening, instead of leaving them blank until something redraws them (#2590).
- HTML import keeps a button or other box sized to its content hugging it, so a longer label grows it instead of clipping, as in the shadcn/ui kit's buttons and overlay triggers (#2593).
- `openpencil convert` refuses an output named for another format, such as `design.pen`, instead of writing a `.fig` archive under that name, and names the path to use (#2599).
- pen.dev 2.26 documents open with their pages, and pen.dev component variants become component sets whose instances show the variant pen.dev picks, instead of the document failing to open (#2562, #2600).
- Layers turned inside auto layout are sized and placed by their turned box, as in Figma (#2603).
- The Behaviour section's Still needed and Recommended lines link each name to its row: clicking it scrolls to and focuses that field, opening More options when the row is there (#2604).
- Saving an opened `.fig` document keeps a path edit that leaves the layer's size unchanged, and no longer adds geometry nothing uses, so the file stops growing on each save and an edit and its undo save the original bytes (#2608).
- Code blocks and tables in AI replies, comments, and other Markdown scroll with the keyboard when they are wider than their space (#2609).
- Swapping an icon, or changing a shader, mesh gradient, or OkHCL color, on a main component's layer now reaches its existing instances, except where an instance overrides that layer's fills or strokes (#2611).
- A design JSX `<Vector paths>` reads its path data in any SVG path syntax, as `d` does, so arcs, relative commands, `H`, and `V` no longer fail a render (#2614).
- Cloud passkeys keep working after an account registers one: adding another, signing in with one, and listing them no longer fail (#2618).
- macOS SF Mono (`.SF NS Mono`) text draws upright in Regular and at its Regular Italic face in Italic (#2543).
- A middle click on the canvas on Linux no longer pastes the selected text as a text layer (#2487).
- React and Tailwind JSX export name HTML and SVG attributes as React does, such as `strokeWidth` and `tabIndex`, and keep attributes React does not alias, such as `white-space`, as written (#2625).
- Standalone HTML export keeps the layers of an auto layout frame in its layout, so a frame that hugs its content keeps its size instead of collapsing (#2627).
- Auto layout and HTML import no longer resolve percentage heights against a height that is still measured from content, inside flex and grid items, as browsers do, and HTML import measures text closer to how browsers lay it out (#2632).
- Saving a `.fig` file no longer fails with "Missing instance geometry address" after a save or PDF export loaded pages that had not been opened while others were still loading (#2559, #2657).
- Closing a loading tab no longer removes the existing file from Recents or reports the cancelled open as an error (#1501).
- An inside stroke follows a frame when layout or a resize changes its size, including a nested instance that grows with its label, and a vector resized the same way scales its path so an inside, centered, or outside stroke follows the new outline (#2059).
- Deleting a variable or collection keeps the layers bound to it, as in Figma, and saves it as deleted (#2595).
- Content that `replace_node` puts in an instance's slot is now the instance's own slot content, so editing the main component or reopening the file no longer brings back the default (#2652, #2674).
- The chat's message field no longer flashes disabled while an agent works, as it did after a page switch and when a conversation got its name (#2678).
- Check again in AI setup restarts an MCP server that was updated or installed outside the app, and an outdated server installed with Bun is shown the `bun add -g` command instead of `npm i -g`. When a coding agent can’t reach OpenPencil’s tools, the warning gives translated guidance instead of an English error: for a missing or outdated MCP server it points at that server’s fix, and otherwise it keeps the agent’s own error under Details. Install commands in AI setup are shown as code (#2681).
- An AI reply goes on while another document tab is in front, instead of stopping when you switch tabs, and the message waiting for it goes next (#2686).
- Library components an agent inserts, and a Pi agent's edits, go to the agent's own document rather than the tab in front, and an agent lists the libraries of its own document's Cloud workspace (#2686).
- A coding agent's running tool call keeps its spinner turning as the agent starts more calls, instead of starting the turn over with each one (#2689).
- A component instance drawn as a behaviour's part, such as a switch's thumb, generates the part, Radix's `Switch.Thumb` or Reka's `SwitchThumb`, instead of a plain element (#2691).
- After signing out of OpenPencil Cloud, Home shows Sign in right away instead of a loading placeholder that stayed until the window regained focus (#2692).
- Upper, lower and title case follow the text's language, so Turkish `i` upper-cases to `İ`, and text without a language is cased the same on every machine; PPTX export cases each range as the canvas shows it (#2693).
- HTML import keeps a heading with balanced text (`text-wrap: balance`) as wide as its longest line, not its whole box (#2695).
- Collaboration data, exported JSX, and searches no longer depend on the computer's locale, so they come out the same everywhere, and searches match Turkish dotted and dotless `i` on any system (#2696).
- Text is measured and laid out in its own document when several are open, so recovered pages and documents an agent edits in a background tab get their right sizes once their fonts load (#2698, #2748).
- Exporting to a file you picked shows a notification when the browser cannot finish writing it (#2722).
- A tab focused from the keyboard shows its focus outline on all four sides and around its close button, instead of only its side edges (#2728).
- Adding a model while the Design agent's model can't run, such as Claude Code next to the placeholder that needs a key, now assigns the new model, so chat works right away (#2729).
- An AI agent keeps working in its own chat's document when you switch tabs, instead of drawing in the document in front (#2729).
- Stored documents stay in Recents when opening one fails offline, signed out, or during a storage outage; only a document its storage no longer holds is removed (#2733).
- Layer previews show text that waited for its fonts, instead of the layer without it (#2745).

### Performance

- Contrast lint is many times faster on frames with thousands of text layers (#2206).
- Exports of images with adjustments are many times faster (#2267).
- Opening a page of a large `.fig` file builds its layers with less copying and comparing; a 25,000-layer Material 3 page loads with roughly 15–20% less CPU time (#2338).
- The HTML import engine downloads a smaller WebAssembly module: 6.0 MB instead of 7.4 MB, 2.3 MB gzipped (#2402).
- Changing a layer inside a frame redraws only the canvas around that layer instead of the whole frame, so editing text, recolouring, or moving a layer in a frame that fills the view no longer repaints the whole view (#2412).
- PNG, JPG and WebP export is about two to three times faster with WebAssembly SIMD (#2421).
- The desktop app is smaller to download: release builds strip symbols and optimize across crates again (#2431).
- The desktop app lists installed fonts for the font picker in about a tenth of the time, about 0.1 s for 462 font files on macOS (#2442).
- Asset thumbnails redraw only the layers an edit changed, once editing pauses, instead of every visible thumbnail on each change (#2449).
- The layers panel no longer rebuilds every row while a large page loads, and builds the rows inside a layer only once it is expanded (#2472).
- Changing a layer inside a filled frame with a drop shadow, such as a card or a spec, redraws only where the layer changed instead of the whole frame and its shadow (#2515).
- Large documents stay responsive while editing: the pages panel no longer redraws every page on each edit, layer thumbnails such as the minimap's draw in a tenth of the time after an edit inside a large frame, and recovery copies of large documents are written less often, so they no longer hold up the editor every few seconds (#2530).
- Opening a `.fig` file is about 30% faster: the reader no longer copies the values it only reads (#2546).
- Open files use less memory: layers share their empty lists and records instead of each keeping its own, about a tenth of a large design kit's memory (#2551).
- Opening a page of a `.fig` file is a little faster: each layer's variable bindings are read once, and saved derived data is shared instead of copied (#2555).
- Large pages fill in faster on first draw, since tiles no longer search and sort the page's chunks again on every frame to estimate their cost (#2561).
- XPath queries that walk between sibling layers run faster in frames with many children (#2572).
- XPath queries that test layer attributes, or stop at a result limit, run faster on large pages (#2574).
- Grouping or wrapping many layers at once, and reordering large variable collections, run faster (#2578).
- Pasting layers that use library styles into a document with many styles runs faster (#2580).
- A canvas scrolled off the page stops playing its shaders, so a page with several canvases, such as openpencil.dev, no longer redraws the ones out of view every frame (#2612).
- Styled text split into many pieces draws faster, and the auto layout spacing overlay works out its gaps once instead of twice (#2616).
- Dragging the canvas with the Hand tool, Space, or the middle button draws the areas it reveals while it moves instead of leaving them blank until it stops (#1936).
- Image previews of large JPEG photos decode at the preview's size in Chromium-based browsers, about twice as fast and with a fraction of the memory (#1936).
- Marquee selection no longer rebuilds the design panel on every pointer move while the same layers stay inside it (#1936).

### Security

- Cloud pages also send `Cross-Origin-Resource-Policy`, `Origin-Agent-Cluster`, `X-Download-Options`, `X-Permitted-Cross-Domain-Policies`, and `X-XSS-Protection: 0`.
- On desktop, an imported web page, HTML file, or pasted page loads its files only from public addresses, so it cannot make the app read from this computer or the local network; a page at `localhost` or a private IP address, such as a development server, still loads its own.
- The desktop app runs its windows under a content security policy that allows scripts only from the app itself, so an inline script or event handler in imported or pasted markup cannot run.
- On desktop, the app itself starts coding agents, the MCP server, and the harness, and asks you in a window of its own before an agent runs a tool other than OpenPencil's own, switches to a mode that never asks, or has an OpenPencil tool read or write a file it named; Claude Code chats start in Manual.
- On desktop, the editor reaches only the files you open, save, or allow, and a recent file from before this release is picked again in the Open dialog.
- The desktop app updates its TLS, certificate, URL, cookie, async runtime, and Zstandard libraries past their published vulnerabilities, and the HTML import engine its URL parser (#2431).
- The desktop app treats IPv4-compatible IPv6 addresses such as `::5` as the IPv4 addresses they hold, so a request cannot reach a private address written that way (#2445).
## 0.17.0 — 2026-11-22

OpenPencil 0.17 adds OpenPencil Cloud, a self-hostable server where teams keep documents, edit them together in live rooms, share, comment, browse version history, and use AI paid from their plan's credits, and FigJam-style boards with sticky notes, shapes, connectors, and draw.io and Mermaid import. It also opens web pages from a URL as editable layers and adds variable formulas, variable fonts with Material Symbols and SF Symbols, Figma's glass, progressive blur, noise, and texture effects, image adjustments, the Scale tool, multi-layer transforms, custom AI prompts and design reviews, coding-agent subagents, and Arabic and Brazilian Portuguese. The canvas is much faster: a change settles in tens of milliseconds instead of over a second, only the tiles an edit touches are redrawn, and large `.fig` files open, switch pages, and save faster in less memory. Auto layout now runs on Taffy, and PDF export draws with Skia.

### Breaking changes

- Shared rooms record document data in a new format, so people on this version and on earlier versions can no longer join each other's rooms, and rooms this browser saved with an earlier version are not converted. Room links use `/rooms/<room-id>` instead of `/share/<room-id>`, so links copied before no longer open.
- Libraries use schema version 2: libraries published by earlier versions are left out of the library list until they are published again. In `@open-pencil/core/library`, `PublishLibraryInput.assetNodeIds` is now `assetIds` and `LibraryAssetDescriptor.sourceNodeId` is now `sourceId`.
- Layers opened from a `.fig` file keep the GUIDs the file saved them under as their IDs, instead of `0:1`, `0:2`, and so on in reading order, so an ID stays the same after a save and reopen. IDs printed by `openpencil tree` or MCP before this release no longer find their layers.
- `SceneNode.lineHeight` and `letterSpacing`, and the same style run fields, are `{ value, unit }` objects in pixels or percent; documents and rooms saved with the old numbers are not converted. `TextAutoResize` no longer includes `TRUNCATE`: a truncating text is `textAutoResize: 'NONE'` with `textTruncation: 'ENDING'`, as Figma stores it.
- Removed from the app: the retained canvas renderer, the Rendering settings section, and the `renderer` URL parameter, since progressive rendering is the only canvas renderer; the Outline text command with `outlineTextSelected` and `selection.outlineText`, since text becomes vectors through Flatten or Outline stroke, as in Figma; and the `selection.setOpacity` command with `canSetOpacity` and `setOpacityTarget`, in favor of `editor.setOpacity(value)`.
- MCP tools that duplicated another tool are merged, and every tool is named verb first: `update_node` takes rotation and lock, `boolean { op }` and `transform_path` replace their families, and `delete_nodes`, `clone_nodes`, and `ungroup_nodes` take `ids`. Tool access settings name tools, so a tool disabled under its old name is enabled again; check Settings › Tool access after updating.
- Design JSX binds component properties with `property(name, default)` in a layer's `text`, `visible`, or an instance's `of`; `propertyRefs` and `properties` on `<Component>` and `<ComponentSet>` are removed. `defineVars(collection, values, options)` defines a collection instead of grouping references, `designVar` takes a variable's name or ID, or its collection and name, without a fallback value, and a missing or ambiguous variable is an error. `textAutoResize="truncate"` is replaced by `truncate`. Code in the Code tab that puts statements before its JSX ends them with `return` and the JSX.
- Plugin scripts run through `eval`, the CLI, and MCP follow Figma's font rule: an edit that lays text out again throws `Cannot write to node with unloaded font` until `figma.loadFontAsync` has loaded every font the text uses, and `loadFontAsync` rejects a font that cannot load or a style the family has no face of.
- Scripts use variables as in Figma's Plugin API: `figma.variables` creates and looks up variables and collections, variables set values with `setValueForMode`, and layers bind with `node.setBoundVariable`; the top-level `figma.getVariableById`, `createVariable`, `setVariableValue`, `deleteVariable`, and collection methods are removed. OpenPencil-only features move to `openpencil`: `bindVariable`, `unbindVariable`, `exposeInstanceSwap`, `getFontStatus`, the OkHCL fill and stroke pairs, and layout and text direction. `figma.booleanOperation` and `figma.flattenNode` give way to `figma.union`, `subtract`, `intersect`, `exclude`, and `flatten`. Scripts no longer reach the scene graph or raw layers; SDK code calls `graphOf(figma)` from `@open-pencil/core/figma-api`.
- The plugin API takes and gives paints in Figma's shape: `gradientTransform` and `imageTransform` are two rows of three such as `[[1, 0, 0], [0, 1, 0]]`, image paints use `scaleMode`, `rotation`, and `scalingFactor` instead of `imageScaleMode`, and strokes refuse geometry keys such as `weight` or `align`. A page's `type` is `PAGE` instead of `CANVAS`, and `figma.root.type` is `DOCUMENT` instead of `FRAME`.
- Variable modes come only from pages and layers, as in Figma: the document-wide shown mode (`SceneGraph.activeMode`, `getActiveModeId`, `setActiveMode`, the `VariableModeFallback` parameter), the Vue SDK's `setActiveMode`, and `activeModeId` in `get_collection` output are removed. `resolvedPaintBindings` is removed, since bound paints hold their colors in `fills` and `strokes`. `VariableValue` includes formula and color-expression objects, so resolve variables before treating non-alias objects as colors, and `TokenExpression.resolved` is optional.
- Every public name of `@open-pencil/*` packages has exactly one import path, and no package re-exports another's names. `@open-pencil/scene-graph`'s root holds `SceneGraph`, `generateId`, `setIdSession`, and the node types; primitives come from `/primitives` and every other domain from its own subpath, such as `/instances`, `/variables`, and `/fields`. `/text-direction` and `/text-picture` are now `/text/direction` and `/text/picture`, `/types` is part of the root, and `/random` and the JSON types move to `@open-pencil/std/random` and `@open-pencil/std/json`.
- `@open-pencil/core`'s root is the editor that `/editor` was; `/editor` and `/kiwi` are removed, and other names come from Core's subpaths or `@open-pencil/kiwi`, `@open-pencil/fig`, and `@open-pencil/pen`. `@open-pencil/vue`'s root holds `provideEditor`, `useEditor`, and `EDITOR_KEY`, with every other composable and primitive on the subpath of its source folder, such as `/canvas`, `/controls/fill`, and `/i18n`. `@open-pencil/kiwi` has no root entry, and `@open-pencil/dom-css`'s root no longer repeats `/browser`, `/export`, `/scene-graph`, or the JSX factories.
- `@open-pencil/dom-css` no longer has a headless CSS runtime: `createHeadlessCSSRuntime` is removed and `createCSSRuntime()` throws outside a browser. Pass `createHTMLEngineRuntime()` from the new `@open-pencil/html-engine` as `runtime` instead. `createBrowserCSSRuntime()` no longer takes `sandbox`: it always lays markup out in a frame that runs no script (GHSA-x4rx-8c38-9hw8).
- Smaller export surfaces: `@open-pencil/pen` exports only `parsePenFile`, `readPenFile`, and the `PenDocument`, `PenNode`, and `PenOverride` types. `@open-pencil/core/clipboard` drops `buildOpenPencilClipboardHTML`, `parseOpenPencilClipboard`, `OpenPencilClipboardData`, and `TextPictureBuilder`, and paste no longer reads the `<!--(openpencil)-->` HTML format, which OpenPencil stopped writing in March 2026. Valibot schemas are named `<name>Schema` in camelCase, such as `serializedLibraryRevisionSchema`, `librarySummarySchema`, and `storedLibraryLatestManifestSchema`.
- CanvasKit is `@open-pencil/canvaskit`, OpenPencil's build of CanvasKit 0.41.1 with Skia's PDF backend: SDK hosts install it in place of `canvaskit-wasm` and serve `@open-pencil/canvaskit/dist/canvaskit.wasm`. `getCanvasKit` from `@open-pencil/core/canvaskit` is the one instance Core and the canvas use, and `initCanvasKit` is gone. In a browser it loads `/canvaskit.wasm` unless the host sets the URL with `setCanvasKitLocator`, passes `locateFile`, or adds `openPencil()` from `@open-pencil/core/node/vite`.
- `exportFigFile` from `@open-pencil/core/io/formats/fig` takes one options object, `exportFigFile(graph, { ck, renderer, pageId, renderHeadlessThumbnail, documentName })`. The same subpath removes `compressFigData` and adds `setFigCanvasCompressor` and `exportFigFileStream`, and `@open-pencil/core/canvas` no longer exports `withFigExportRuntime`. In `@open-pencil/fig`, `patchFigArchive` returns a `ReadableStream` and `compressFigDataSync` is removed in favor of `writeFigArchive`.
- `SceneGraph.updateNode` writes fields as given and no longer detaches shared styles; detach first with `styleDetachmentChanges` from `@open-pencil/scene-graph/shared-styles`, where `sharedStylePatch` and `sharedStyleDetachPatch` moved. `reorderChild` is removed in favor of `insertChildAt`, `LAYOUT_AFFECTING_KEYS`, `TEXT_PICTURE_KEYS`, and `GLYPH_AFFECTING_KEYS` are exports of `/fields` and `/text/picture`, and code that writes into a variable or collection directly calls `willChangeVariable` or `willChangeCollection` first, so undo records the change.
- Vector and geometry APIs moved. A vector's per-region paints live on its network (`VectorRegion.fills` and `fillStyleId`), and `cloneVectorNetwork` is in `@open-pencil/scene-graph/copy`. `lineArrowEndpoints` gives way to `lineStrokeEnds`, `StrokeCorners` is `StrokeShape`, `clipPolygon` and `clipBoundsToPolygon` are in `/clipping`, `strokeRuns` and `addStrokeRunToPath` in `/paths`, and `vectorNetworkToSVGPaths` in `/vector-network`. `evalCubic` and `geometryCommandCoordCount` are replaced by `cubicPoint` and `readGeometryBlob`, and `computeVisualBounds` and its siblings by `computeContentBounds` from `@open-pencil/core/io/formats/raster`.
- Text nodes and style runs have a `fontStyle` face name, and `FONT_WEIGHT_NAMES` uses Google Fonts' names ("SemiBold"). `weightToStyleName`, `weightToFigmaStyle`, `styleToVariant`, and `normalizeFontStyleName` are removed, `weightToStyle` is `faceLoadKey`, the desktop `list_system_fonts` command and `setHostFontCatalog` list each face with its style, weight, and slant, and the typography SDK's `weights` is `faces`, with `faceName` and `setFace`.
- `@open-pencil/core` replaces `state.play` with `state.canvasView` and `state.readOnly` with `state.hostRestrictions`; read how a canvas behaves from `resolveEditorProfile(state)`. Vector edit mode no longer has a history of its own: `nodeEditUndo`, `nodeEditRedo`, and `NodeEditState.history` are removed in favor of `undoAction` and `redoAction`, and `cancelGesture` replaces `nodeEditCancelDrag`.
- In `@open-pencil/vue`, `CanvasRoot` takes pointer input and typing itself, so a host that also calls `useCanvasInput` or `useTextEdit` drops those calls or passes `:input="false"`. `useCanvas` no longer takes `onPresented`; listen for the editor's `render:presented` event. `useCanvasVirtualReference` takes the view to project through instead of the editor, `usePosition()` gives each value through `panelProp('x')` and the like, `isConstraintEligible` moved to `@open-pencil/scene-graph/constraints`, and `FillSwatch` no longer takes the state of an enclosing `BindableValueRoot`. Messages drop `useRenderingMessages` and `panels.toggleExportPreview`, and replace `linearGradient` and `radialGradient` with `gradient`.
- SDK shortcuts are TanStack Hotkeys chords such as `Mod+S` instead of tokens such as `MOD+S`: `EditorCommandMetadata.shortcut` and `aliases` replace `keybinding`, and `TOOL_SHORTCUTS` and `toolKeys` are keyed by chords. `formatShortcut` takes a `HotkeyChord`, and `shortcutPlatform`, `shortcutCode`, and `shortcutEvent` are removed in favor of TanStack's `detectPlatform` and `matchesKeyboardEvent`.
- `SkiaRenderer` drops the box and corner arguments from its fill, stroke, clip, and effect methods and removes `drawArc` and `makeRRectWithOffset`. `@open-pencil/core/canvas` replaces `outlineStrokeNodesToVectorProps` with `outlineStrokeLayer` and `layersToOutline`, `copySelectionAsSVG` returns a promise, `runsAfterTyping` replaces `adjustRunsForInsert`, `IconPath` carries `fills`, `strokes`, and `tint` instead of paint strings, and `createDesignJSXRenderer` takes a `vectorBounds(network)` service.
- Linux package managers see a 0.17.0 beta as newer than `0.17.0`, so remove a beta installed from a `.deb` or `.rpm` before installing this release.

### Added

- OpenPencil Cloud keeps documents on your team's server, ready to self-host. Connect a server in **Settings → Cloud**, which also holds the hosted service's waitlist, and sign in with email and password, Google, Apple, GitHub, or two-step sign-in. Home lists the server's workspaces and the documents shared with you; every account starts with a workspace of its own and can create team workspaces whose admins invite people by email as admins, editors, or viewers. **File → Save to…** saves the open document to a workspace or bucket, and a status beside the name appears when the document is offline, couldn't save, changed in two places, with the choice to keep both versions, or is view only. On the official server, Cloud is in beta.
- Opening a Cloud document joins its live room, so everyone with it open sees edits and cursors as they happen while one editor saves for all. **Share** invites people by email and turns on a link that opens the document for guests, within what the plan allows. In the web app the address bar shows the open Cloud document, so a reload or the address reopens it for anyone with access, and the web editor offers to open invitations and shared links in the desktop app. A viewer's document is read-only, as in Figma: layers can be selected, copied, and exported, the toolbar keeps Move and Hand, and edits from the canvas, panels, shortcuts, and agents are refused.
- Cloud documents have version history, comments, and a Trash. **File → Show version history** lists named versions and autosaves: look at one read-only, restore it for everyone in the room, duplicate it, or copy a link to it, and **File → Save to version history…** (⌥⌘S) names the document as it is now. Comments are kept by the server under each person's account; typing `@` mentions people who can open the document and emails them, and threads with new replies show as unread. Deleted documents go to Trash on Home, which shows who deleted each one and how long it stays, to restore or delete forever.
- A Cloud server has its own pages for accounts: **Profile** changes your name, email, and picture, **Sessions** lists where your account is signed in and signs out any of them, and Notifications chooses which comments arrive by email. The server emails you about a sign-in from a new address and about changes to two-step sign-in, in your language. Accounts can make personal access tokens for scripts and CI, sent as `Authorization: Bearer <token>`, and can be deleted after saving their files as one zip.
- Cloud plans belong to accounts: every workspace takes its owner's storage, credits, and features. Servers can sell plans and credit packs through a billing service named by `[billing] endpoint`, with a **Plan** page at `/account/plan` that shows what the plan includes, and plans can be priced by the seat. An account that holds its whole storage allowance becomes read-only until space is freed or its plan grows: its files still open, download, and delete, and the editor shows **Storage full**.
- OpenPencil services pay for AI and web search from one account's credits: choose **OpenPencil Cloud** as a model's provider in **Settings → Models**, or sign in on a fresh install with a plan that includes AI and the app sets up the model the server recommends for each kind of work. The chat shows the credits left, and a banner warns when they run low or run out. Self-hosted servers run `openpencil-services`, which forwards requests to one OpenAI-compatible provider with your key and holds each account to its monthly allowance.
- Cloud administrators get a console that lists people, access requests, email, activity, and documents as searchable tables, where they suspend accounts with a reason, reset a locked-out person's two-step sign-in, and download a document, which Activity records. People who open a document from a share link can report it, and administrators can take it down, revoke its link, or suspend its owner. A server can open one workspace to everyone as a community gallery at `/community`, and can set a minimum editor version, so older desktop apps offer their update instead of connecting.
- Self-host OpenPencil Cloud from npm (`npm install -g @open-pencil/cloud` provides `openpencil-cloud` and `openpencil-services`) or from the image `ghcr.io/open-pencil/cloud`; `compose.self-hosted.yml` starts it on one machine with a database, storage, and email. Configuration covers `[legal]` links with terms acceptance, GitHub sign-in through a GitHub App, collaboration rooms in the EU on Cloudflare, and optional PostHog error tracking that omits account and record IDs by default. The server, its services, and its pages are under the Apache License 2.0, while the protocol the editor speaks to it stays MIT; `VITE_OPENPENCIL_CLOUD=off` builds the editor without Cloud.
- Boards: Home and the New file tab (⌘T) offer Design and Board side by side. A board has FigJam's tools (sticky note, shape, connector, section, text), its keys, a dot grid, and a 16-unit snap grid, and saves and opens as a FigJam `.jam` file. Boards open on the canvas and their tools alone, with the panels a click away and the AI chat floating over the canvas, and a selection gets FigJam's selection toolbar with colour, outline, text, alignment, and wrap-in-section menus.
- FigJam sticky notes and shapes with text open from `.fig` files, paste from FigJam, and save back so Figma shows them as its own (#1118, #1114). The sticky note tool draws or places notes, and the Shape tool picks any of FigJam's 30 kinds from a searchable grid; the Design panel sets their colour, text size, typeface, and author line, with FigJam's palette. Shapes grow to fit their label, and scripts and design JSX read and write both, as `<Sticky>` and `<Shape>` in JSX.
- FigJam connectors open from `.fig` files and paste from FigJam bound to the layers they join, route as FigJam does when those layers move or resize, and save back so Figma keeps them live (#616). The connector tool draws them between layers or points, their end handles reattach them, double-click types a label, and the Design panel sets their line type, end caps, colour, weight, and dash. Scripts and agents use `figma.createConnector()` and `create_connector`, and design JSX writes `<Connector from="A" to="B">`.
- Open draw.io diagrams and Mermaid flowcharts as FigJam shapes and connectors: `.drawio` and `.dio` files and draw.io's editable PNG and SVG exports keep their colours, labels, arrowheads, bend points, layers, and containers, and `.mmd` and `.mermaid` files, or pasted Mermaid, are laid out automatically. Designs save as draw.io files from **File › Export selection** and the Export panel, and agents import Mermaid with `import_mermaid`. Text can be written in Markdown through `set_text` with `markdown: true`, `openpencil.setTextMarkdown()`, and `<Text markdown>`.
- Arrange › Tidy Up, Pack Horizontal, and Pack Vertical work as in Figma, on Figma's keys. An Auto Arrange submenu spreads overlapping layers apart, packs them into rows, or lays shapes out along their connectors as a flow, tree, radial map, or network, and agents get the same as `arrange` modes.
- Open a web page as editable layers with **File → Open from URL…**, which brings the stylesheets and pictures the page links: the desktop app opens any address, the browser sites that allow it, and `openpencil import` accepts a web address. The dialog chooses the window size the page is laid out at (Desktop, Tablet, or Mobile) and, in the desktop app, whether the page's scripts run first, so a page that builds itself with JavaScript usually opens with its content. The tab shows the open's progress, and closing it cancels.
- Place and paste HTML: pages dropped on the canvas become editable layers, **File → Place…** places images, SVG files, and HTML pages, and text copied from a web page pastes as one text layer, as in Figma, with **Paste as layers** to lay the copied HTML out instead. HTML import keeps tables, multi-column CSS grids, and centered and margin-spaced blocks in auto layout, draws inline SVG and CSS mask icons as vectors named after their Iconify icon, and keeps `::before` and `::after` content and CSS counters.
- Number and true/false variables take live formulas: references show as pills, the field shows the result, and formulas survive undo, copy and paste, sharing, and `.fig` saves. Formulas can also use text and colors, join text with `+`, and call `if()`, `text()`, and `truthy()`, and text and color variables can hold them. The token stylesheet writes number formulas as `calc()` over the variables they use, and CSS expressions complete token names, preview what the browser computes, and can be added to any number mode.
- Bind more to variables, as in Figma: a layer's visibility to a boolean or text variable, a text layer's content to a text or number variable, and a shadow's colour, blur, spread, and offsets or a blur's radius, so effects follow a variable mode (#1712). CSS, HTML, Tailwind, and design token export write bound effect fields as their variable. Frames and pages show a row in Appearance for each collection with more than one mode, and the `set_variable_mode` and `get_variable_modes` tools switch and read modes.
- Variable fonts draw every style they cover from one file, at the axes Figma draws them, and `.fig` exports, copies pasted into Figma, and PDF exports keep each glyph's shape at those axes. Set a font's axes, such as weight, width, or optical size, in the Typography section for the whole text or the selected characters; plugins, the `set_font` tools, and design JSX read and set them. Inter ships as its variable files, so every weight and italic draws offline.
- Material Symbols icons draw from Google's variable fonts in the Outlined, Rounded, and Sharp sets, and the Icon section sets their optical size, weight, fill, and grade. On macOS 14 and later, the desktop app's icon picker offers SF Symbols, with weight, scale, palette, and multicolor rendering; documents keep the outlines, so they draw on every platform. `insert_icon` and Design JSX `<Icon>` take `options` for both.
- Figma's glass, progressive blur, noise, and texture effects render on the canvas and in exports, keep their settings through `.fig` files, the plugin API, and design JSX, and can be added and edited in the Effects panel, with start and end handles on the canvas for progressive blur. Noise matches Figma's grain statistics rather than its exact pattern. Drop shadows gain Show behind transparent areas, and layers, fills, strokes, and effects gain the plus darker and plus lighter blend modes.
- Image fills and strokes draw their exposure, contrast, saturation, temperature, tint, highlights, and shadows adjustments on the canvas and in exports, matching Figma's output, and the image fill picker sets them with sliders (#2241). The picker also sets a tile's scale, turns images by 90°, takes a dropped PNG, JPEG, or WebP file, and searches Unsplash or Pexels with **Stock photo**, crediting the photographer. **Vectorize** can use QuiverAI's Arrow 2 model with your own API key.
- The Scale tool (K) resizes layers with their text, strokes, effects, radii, spacing, and vector geometry in proportion, as in Figma. With several layers selected, the handles on their selection box resize them all together and its rotation handle turns them about its center, with snapping, Shift for proportions or angle steps, mirroring past the opposite edge, and one undo step (#1919).
- More of Figma's canvas: a selected layer shows its constraints as dashed lines to its parent's edges, the Eyedropper tool (I) picks any color on the canvas with a loupe, a selected ellipse shows arc handles, Group wraps a single layer, and Ungroup takes apart frames, boolean operations, and sections. Copy properties and Paste properties (⌥⌘C, ⌥⌘V) carry the look of one layer to others through the system clipboard, to and from Figma.
- The pen and vector edit mode follow Figma: the pen snaps each new point to the path's own points with a red guide, a pen click away from an open path starts a new piece of the same layer, segments select and drag, deleting a middle segment splits a path, and clicking a filled region selects it. Undo steps through a pen path point by point, and each vector edit is its own step of the document's history (#1894). Text on a path is edited along the path, with the caret and selection following the curve.
- The layers panel shows each vector, rectangle, ellipse, line, polygon, and star as its own outline, and pins a top-level frame's row while you scroll through its layers, as in Figma.
- Sections, frames, components, and instances take a status from the document's own list of states, such as Draft, In review, or Ready for dev, shown beside their titles on the canvas (#1203). Figma's Ready for dev and Completed open and save as Figma's own statuses, and scripts and agents read and set statuses.
- Component behaviours cover more: a Tab behaviour for tab triggers drawn as instances of a component, as in the shadcn/ui kit (#1710), and an invalid state for form controls, which preview shows and generated Vue and React components take as an `invalid` prop that sets `aria-invalid` (#1716).
- Published libraries carry the file's styles and variable collections beside its components, and a thumbnail for each component. Inserting or updating a library component brings in the styles and variables it uses as read-only library copies, and updating a library redraws the document's copies in place, so instances keep their overrides, also on layers the library renamed.
- Choose how tightly a document's `.fig` is compressed in the Design panel's Document section: Fast, as Figma saves, Smaller, or Smallest. The choice is stored in the file and Figma opens all three. Saves in the browser and of opened files on desktop write Zstd instead of deflate, so they come out smaller at every setting.
- Home lists unsaved work kept from documents closed without saving or open when OpenPencil quit, with a preview of each, in place of the recovery prompt at start. In the desktop app and for files in storage, a file reopens on the page and at the view it was left at (#1675), and crowded comment pins gather into one bubble with their count when zoomed out.
- System notifications cover an AI agent waiting for your permission, a reply that finishes or fails, a mention or reply in a Cloud comment, a failed autosave, which stays shown with Retry save, and a Cloud file that changed in two places or became view only. Clicking one opens that document; choose them under Settings › Notifications.
- A Help menu gathers the documentation, keyboard shortcuts, release notes, the tour, Check for Updates…, Diagnostics, and **Report a problem…**, which in official builds sends a report you describe, or an unexpected error, to the OpenPencil team only once you choose **Send report** (#2009). The desktop app can follow nightly builds from Settings → Updates → Update channel, and Settings → General can turn off the update check at startup.
- Arrange the interface: dock the toolbar to any edge of the canvas (#1825), split the canvas view to the right with ⇧⌘\\, switch tabs with ⌃Tab and ⌃⇧Tab, choose an interface size of 100%, 110%, 125%, or 150% without changing canvas zoom, scale the zoom speed of mouse wheels and pinches, and choose how many recent files the desktop app keeps.
- OpenPencil is available in Arabic and Brazilian Portuguese. In Arabic the interface reads right to left: panels swap sides and menus, lists, and dialogs mirror, while the canvas, numbers, colors, alignment, and code stay left to right; Mirror the interface in General settings turns it off.
- Write your own AI instructions in **Settings → Prompts**, added after OpenPencil's or in their place, with your own prompts for design reviews, chat titles, and compaction summaries (#2132). `/review` asks the Review model to review the selection or page as an art director, from the layers' structure and lint findings, with a render when the model reads images; **Fix these** sends the findings to the Design model (#2119).
- The AI chat handles long and busy conversations: it compacts what came before automatically before the context window fills up, or with `/compact`, and a Fast model names each conversation. Type `@` to mention a layer, page, or skill and `/` to run a skill or an ACP agent's command, and messages written while the assistant works wait for it instead of being blocked. Agent Skills (SKILL.md folders) load when a request matches, managed in **Settings › Skills**, and agents search the web with `search_web`, through OpenPencil Cloud or an Exa key.
- More coding agents and accounts in the desktop app: Cursor, Grok Build, and Antigravity CLI as the design agent, and sign-in with ChatGPT to use a ChatGPT plan's models without an API key. AI setup shows whether Claude Code, Codex, and Pi are installed and signed in. Claude Code and Codex chats continue in the agent's own session when reopened, revert and restore their edits, and choose the agent's model, thinking level, and modes such as Plan from the composer. Subagents each show as their own agent on the canvas, with a card in the chat that opens what they did (#2033, #2076), and Settings → Usage counts coding agents' tokens.
- Design JSX writes more of the document: `defineVars` and `defineMode` define variable collections and modes, updating them when the same JSX runs again, `mode` pins a layer's variable modes, `exposed` exposes a nested instance's properties, and code may begin with statements that end with `return`. `<Vector>` takes SVG path data or Figma's `vectorPaths`, and `<Ellipse>` draws arcs and donuts with `startAngle`, `endAngle`, and `innerRadius`; any layer flips with `flipX` and `flipY`.
- Scripts use more of Figma's plugin API: paint, text, effect, and grid styles (`figma.createPaintStyle()`, `getLocalPaintStylesAsync()`, `set…StyleIdAsync()`, and their siblings), `node.exportAsync()` and `exportSettings` (#1812), `fillGeometry`, `strokeGeometry`, `outlineStroke()`, `getCSSAsync()`, `figma.setCurrentPageAsync()` and `page.loadAsync()`, `figma.createImageAsync(url)`, `figma.getImageByHash()`, `figma.util`, and properties such as `guides`, `leadingTrim`, `openTypeFeatures`, and `removeOverrides()`.
- For agents and the CLI: `list_recent_files` lists recently opened files inside the MCP root, `set_image_fill` fills a layer from `image_path` instead of Base64 a client can cut short (#1830), and `get_jsx` returns JSX too long to show whole as an outline, writing the complete JSX to a `path` (#2114). `openpencil convert` reports a font it cannot load and takes `--font-policy`, and the CLI reads the `.pen` libraries a `.pen` document imports.
- For SDK hosts: `setHostRestrictions` narrows the editor to some tools, handle-only path edits, or move-only layers, with `editor.asHost(run)` for the host's own edits; `pen:pressed`, `pen:released`, `cancelGesture()`, and `setSnapTargets` follow and refuse the pen; `setMovePolicy` decides where moves put layers; and `recordEdit({ joinStep })` adds a host's response to the undo step it answers. `useEditorKeyboard` binds the editor's keyboard, `<CanvasRoot><CanvasSurface /></CanvasRoot>` is a working editor canvas, and `openPencil()` from `@open-pencil/core/node/vite` serves CanvasKit, the bundled fonts, and HarfBuzz's subsetter.
- New npm packages: `@open-pencil/cloud`, the Cloud server, its contracts, and its typed client; `@open-pencil/html-engine`, the HTML and CSS layout engine HTML import runs on; `@open-pencil/std`, a dependency-free standard library; `@open-pencil/theme`, the editor's design tokens and controls as tailwind-variants configurations; and `@open-pencil/oxlint-plugin`, OpenPencil's code conventions as Oxlint rules.

### Changed

- Home is one tab pinned first that never closes and lists places in a sidebar: Recent files, the storage bucket, and the Cloud workspaces of the server you connect each have their own page. Designs open in tabs of their own, + and ⌘N start a new design, and ⌘T shows Home. Recent files show sharp previews of their whole cover page and leave the list one at a time, from Remove from recent.
- The menus follow the tab in front: on Home and in a New file tab they leave out Object, Text, and Arrange, and in the desktop app items that cannot act, such as Group with nothing selected, are greyed out, as in Figma.
- Auto layout and grid run on Taffy, the engine HTML import lays pages out with, and size Fill layers in rows as Figma does where they came out narrower before, such as an image that fills its row (#1763).
- Imported HTML, in the app and the CLI, lands where a browser lays it out at 1440×900, or the window size chosen when opening a URL: CSS grid, floats, viewport units, media queries, and the page's linked stylesheets place layers as on the page, auto layout is kept wherever it reproduces the page, and text is set in the page's own `@font-face` fonts or the first available family of its font list.
- PDF exports, from the editor, `export_pdf`, the CLI, and the MCP server, draw what the canvas draws with Skia's PDF backend: fonts are always embedded and stay searchable, each paragraph keeps the lines the canvas breaks it into, Arabic and other shaped text keeps every letter and its order, variable fonts embed at the axes they are drawn with, and blurs, shadows, images, and shader fills come out as on the canvas.
- The layers panel lists the front-most layer first, as in Figma, and an auto layout's layers in their flow order; dropping a layer above another puts it in front of it.
- Lines and arrows select by their two ends, as in Figma: dragging an end turns and stretches the line, Shift holds it to 45° steps, and Alt keeps its midpoint. Dragging a straight segment in vector edit mode bends it at a new point (#1848).
- Outline stroke and Flatten work as in Figma: Outline stroke replaces each stroked layer by its fill and, above it, its stroke filled with the stroke's paints, keeping rotation, opacity, and effects, and turns text into glyph vectors. Flatten turns text into a vector that keeps each character's colour, its underlines and strikethroughs, and the text's opacity, blend mode, and effects (#1524).
- Text on a path is shaped with HarfBuzz, so it keeps every kerning, ligature, and contextual form its font defines, and when selected it shows its path, box, and handles instead of a filled band over its lettering.
- Web fonts from Google Fonts and Fontsource load as their variable files, one download per family. Font settings, including system font access, online font providers, fallback packs, and the downloaded font cache, moved to **Settings › Fonts**.
- `.fig` files OpenPencil writes carry the `meta.json` Figma writes: the document's name, the thumbnail page's background, and the thumbnail's size, instead of an OpenPencil version, app name, and creation time. Designs saved without a Cover page get a thumbnail of their first page, as Figma's files do.
- Zoom to fit and zoom to selection fill the canvas with the layers inside the margins Figma keeps, zooming in past 100% for small layers; a page opens fitted to its layers on its first visit and returns to the view it was left at after.
- Colour and fill pickers are laid out as Figma's: a square colour area, the eyedropper beside hue and alpha, and a gradient stop's colour in a picker of its own. The Effects panel labels every shadow and blur setting, and blurs no longer offer a blend mode (#1942). Panel fields keep units beside the number, colour previews are the same 16 px swatch, and the variable button sits at the end of every field.
- Settings groups its pages under App, AI, and Data & privacy: snapping and the toolbar are on **Editor**, AI & agents is **Models**, and Media is **Image services**. Every setting with a default offers **Reset to default**. **Add model** starts by choosing what the model runs on, and Tool access sets the built-in AI's tools while the local MCP server's tools are set from the MCP page.
- Guided AI setup gives each role the provider's recommended model, unless what you assigned still works. Recommended models now include Claude Fable 5.2, Claude Haiku 5.5, GPT-6.2 Sol and Astra, GPT-6.1 Terra, Gemini 4 Carbon and Argon, GLM-5.3-FlashX, DeepSeek Flash, and MiniMax-M3.1-Flash; earlier models remain available from the full model list.
- The chat shows that an agent is working for the whole reply, replies fade in word by word, Claude Code's thinking appears as summaries, the Pi agent runs Pi 1.5, which connects to MCP servers itself, and each of your agents on the canvas has a color of its own.
- An MCP, CLI, or WebMCP call that names no document works on the document its session last worked on, instead of whichever tab is in front, so agents stay in their own documents while you switch tabs; with none it fails and names the open documents to pass as `document_id`. Every CLI command that works on one page takes `--page` or `--page-id`.
- Agent tools are stricter: `batch_update` applies all of its operations or none (#1651), `render` with `replace_id` updates the layer in place, so it and its matching descendants keep their ids and bindings (#2118), and `arrange` spreads overlapping layers apart by default; pass `mode: "grid"` for the grid.
- JSX export, in the Code panel, `get_jsx`, and the CLI, starts with the `defineVars` and `defineMode` for the variables its layers use and writes each bound value through its prop, as in `bg={theme.Surface}`. Design JSX warns about an unknown enum value and renders the rest, `designMode` also takes a mode's ID, and `dashPattern` dashes every stroke without a dash of its own (#2186).
- The tour opens from the OpenPencil Cloud gallery instead of a copy built into the app, so it needs a connection, and its tips show both macOS and Windows/Linux shortcuts (#2072).
- Smaller changes: on phones, Share sends a room link through the system share sheet; a new profile opens documents with design-issue markers off; and the web app offers a new version in a notification with a Reload button instead of reloading under you.
- The daily ping also reports how many days the install has pinged, as a doubling step (1, 2, 3–4, 5–8, and so on) rather than the number itself.
- `@open-pencil/core` declares `ai` as an optional peer dependency.

### Fixed

- `.fig` files open more faithfully: image crops, rotated lines, icons shown through a nested component property, and instance swaps, theme colours, and positions on pages opened after the first. Files open when a layer's visibility is bound to a variable, when variables use expressions OpenPencil cannot evaluate yet, such as `VAR_MODE_LOOKUP`, when an instance leads back into its own component (#2191), and when layers hold a NaN or Infinity, such as stroke weights saved by OpenPencil 0.16.
- Saving `.fig` files loses nothing: edits made by scrubbing a number field or dragging a handle, layers grouped or moved into a frame, and the positions auto layout changes are saved instead of dropped. Documents save and load pages again after a layer of a component is deleted (#1425, #1427), after moving a component with an instance in slot content, and with vector masks. Components and pages keep their order (#1707), a page's variable mode is saved, and flipped layers keep the flip.
- Saving a large `.fig` writes the archive as it is produced, so a desktop save of several hundred megabytes no longer runs out of memory. A save that fails partway leaves the previous file in place and stays visible with a retry, and saving from MCP or the CLI to a path that is not `.fig` or `.jam` fails before writing.
- Image fills keep Figma's adjustments when edited and saved (#2233, #2268), and video fills from `.fig` files draw their poster frame instead of nothing, with saves, exports, copies, and rooms keeping the video (#1858).
- Instances keep what they set, as in Figma: a rescaled instance's vector shape after reopening, overrides on nested instances and slot content, cleared fills, strokes, effects, and text styles, plain colours set over variable-bound paints, and names when opened in Figma. Nested instances keep their own align, grow, and constraints instead of taking their main component's (#1883), and switching a variant keeps layers, IDs, and overrides wherever the new variant has a layer of the same name. Duplicating an instance from a `.fig` file with two instances of the same component no longer makes the document fail to save.
- Component sets follow Figma: the default variant is the one Figma picks, sets from files that save no variant values, such as the shadcn/ui community kits, list their values in Figma's order, sets made in OpenPencil open in Figma as component sets, and their properties appear once, on the set (#1699, #1737). An instance of a library component set lists every variant and switches to any of them (#1811).
- A paint bound to a color variable keeps a color or opacity written over it until the variable's color for that layer changes, as in Figma (#2047). Layers keep their text, fill, and stroke styles when variable bindings resolve, variable modes open in Figma's order with Figma's default mode, and saving gives a variable whose ID Figma cannot read a new one.
- Libraries: text links inside a library component point at the component's own layers (#1906), inserted components keep their instances' overrides and instance-swap defaults, and `openpencil libraries publish` gives a component without an asset key a valid one instead of failing.
- Text keeps each font face's own style name ("Semi Bold", "Book", "Italic"), so text saved to `.fig` or copied to Figma no longer opens there as a missing font. Faces that weight alone cannot pick, such as Avenir Book or Roboto Condensed Bold, load and draw as themselves, as do Windows fonts listed under families of their own (#2123, #2131). Text in a style its font lacks draws in the face the font has instead of a slanted or emboldened imitation, and text is laid out again once a font that was still loading arrives, instead of staying blank (#1821, #1947).
- Emoji in text from Figma draw as emoji instead of squares and keep drawing in Figma after a save, and the caret treats an emoji as one character. Japanese, Chinese, and Korean text in web fonts draws in the browser app. CJK text no longer runs CanvasKit out of memory after repeated edits (#1684), and documents with thousands of texts in a large variable font, such as Noto Sans SC, open instead of running out of memory (#1761).
- Text is laid out as in Figma: baselines sit on the whole pixel Figma draws them on, fractional and zero line heights take Figma's heights, letter-spaced text no longer gains an ellipsis or an extra line break (#1857, #2149), auto-width text keeps each line whole in a narrower auto layout frame, and a fixed-size text grown past its box draws its other lines instead of being cut off (#1885). Truncation set through the plugin API or tools works instead of failing with an invalid enum value (#2028), and gradient-filled text spreads its gradient across the layer.
- Editing text keeps styles: text typed at the edge of a styled range, after Enter, over a selection, or pasted keeps that range's colour, font, and variable bindings, and styles set from the design panel apply to every character of a text styled in ranges. The caret takes the colour of the character before it, so it shows on light text over dark backgrounds.
- Text drawn from the glyphs saved in a `.fig` file, because its font is missing or loading or it is set on a path, has smooth edges (#1799), keeps accents and descenders past its box (#1805), and places the caret where you click while edited. Resizing text on a path lays it out again along the resized path instead of scattering the old letters.
- Clicks select as in Figma (#1664): a single click inside a selected frame keeps it selected, each double-click goes one level down, a group's empty area no longer takes clicks, and shapes are picked only where their fill or stroke draws (#1685). Clicks pass through locked layers (#1941), Escape clears the selection at any depth, and Shift-dragging a selected layer moves it instead of dropping the selection (#2113).
- Continuing a vector's path with the pen grows that same layer, which keeps its name, position, parent, and style. The pen closes paths as Figma does (#1861), removing a point where three or more segments meet no longer leaves the shape filled as an open path, editing a path no longer stretches its gradient, and Flatten keeps each layer's fill on its own part of the vector, with rounded corners and ellipses as one curve each instead of dozens of points.
- Groups span only their visible layers, refit when a layer inside is hidden, shown, deleted, or moved out, and remove themselves when left empty, with undo bringing them back (#2140). Layers in a group keep their own constraints against the frame around it (#1914). A rotated layer resizes along its own axes, resizing keeps stroke weights and no longer rounds the layers inside a frame to whole pixels (#1816), and typing a width or height for a frame places its layers by their constraints.
- Auto layout matches Figma in more cases: negative item spacing and padding (#1884), a frame with nothing to hug keeping its size, wrapped rows spaced and aligned as set (#2145), and duplicates placed in the flow.
- Strokes draw as in Figma: per-side weights as one ring with filled corners (#2094), dashes laid out per side and corner with whole dashes (#1973), lines with their caps and arrow heads at Figma's size, and inside or outside strokes that follow stars, polygons, arcs, and vectors. A dashed stroke keeps its dash pattern when a document is saved and reopened, also on a layer inside an instance (#2186), and a gradient stroke on a straight line draws instead of stopping the canvas.
- Shadows, masks, and blurs draw as in Figma: shadows are cast from everything a layer draws, including strokes, children, and boolean operations (#2133), and draw out to their faint edge instead of stopping at a canvas tile (#1808). A rotated, flipped, or blurred mask masks everything it covers, layers with opacity or a blend mode draw whole when rotated instead of being cut off (#1767), boolean operations keep their operands' strokes and orientation, and tiled images draw at their own size and scale.
- Exports take a layer at the size Figma exports it (#1847, #2094), text is measured by the ink of its glyphs (#1812), PNG, JPG, and WebP exports no longer blur an image placed at its own size (#1859), and WebP and JPEG export work on macOS desktop and in Safari. `export_image` works for a document whose canvas is not on screen and says why it returned no image (#1169).
- SVG export sets text on the lines and baselines the canvas draws, in the case it is set to show, keeps inside and outside strokes on their side, arrow heads, fill and stroke opacity, and image fills as the canvas draws them, and draws background blur behind the layer, shadow spread, and shadow blend modes; effects SVG cannot draw are listed in the export's warnings. Exports from the CLI and MCP server running at the same time no longer draw one document's shapes in another's.
- HTML and Tailwind export draw linear, radial, and angular gradient fills and stacked fills with their blend modes, blur layers and shadows as the canvas does, where blurs were 2.3 times as strong, and keep text shadows and each layer's constraints. HTML bundle export keeps SVG images inline instead of writing `.svg` files that could run script (#1869), and JSX export no longer fails for a layer with a noise effect (#2115).
- Imported HTML draws closer to the browser: borders take room inside their boxes and appear only on the sides a page gives a width, generic font families use real fonts, CSS transforms, `white-space: nowrap`, percentage corner radii, and unitless line heights are applied, lists stay in one text layer, and linked pictures appear instead of empty layers. Pages are set in the fonts they load with `@font-face`, and HTML imported in the dark-themed app is styled in the light color scheme.
- Import SVG keeps content hidden by `visibility` or `display` as hidden layers (#1166), applies a transform on the root `<svg>`, scales stroke weights by element transforms, draws gradient strokes, and leaves `fill="none"` shapes unpainted instead of black. Iconify icons draw in their set's own box, so sets without a size, such as Bootstrap Icons, fill the icon, and icons with gradients or `xlink:href` draw instead of coming out black or empty.
- `.pen` files draw as in pen.dev: strokes, gradients, blend modes, and blurs (#1324), turned, mirrored, and grouped layers, text weight, wrapping, and alignment, auto layout with space-between and absolute layers, and icons from Lucide, Feather, Phosphor, and Material Symbols. Variables resolve in every theme across several theme axes, and a document with many theme axes opens instead of hanging (#1829). Instances keep their component's layout and paints, and documents whose overrides replace layers save as `.fig`.
- The plugin API follows Figma more closely: variant properties rename and read as in Figma, inserting and deleting characters keeps each character's style, paints set in Figma's shape take effect, setters refuse values of the wrong kind or NaN and Infinity with Figma's messages, and `figma.viewport` and the `zoom_to_fit` and `set_viewport` tools move the canvas in the app (#1390). `figma.flatten()` and boolean operations in `openpencil eval` make real vectors instead of a placeholder box.
- Design JSX exports components, component sets, and instances with their `property()` bindings, property values, and overrides, so they render back as linked components, and exports several layers as one expression in a fragment. It rejects an instance variant value the set does not have, leaves out a layer prop of the wrong kind as its warning says (#2071), and replacing a layer keeps the original when the replacement fails to render, in the original's place among its siblings (#1428, #2120).
- Agent edits are safer: an agent's undo step holds only its own changes, a tool call or `eval` script that fails part way is rolled back, and an MCP call that times out is cancelled in the app instead of editing later (#1866, #1900). Agents can no longer add layers inside an instance, which left the document unable to save as `.fig`. Tools read pages that have not been opened yet, and text changed to a font that had not loaded takes its real size.
- The MCP server no longer runs out of sessions after failed initializations or cancelled calls and closes sessions idle for 15 minutes. The desktop app waits up to 20 seconds for a slow-starting server and ends the server process when it stops or quits (#1167), and on macOS 14 and later agents keep editing while the app is hidden or the screen is locked (#979, #2184). Design files up to 256 MiB open through MCP and from web links, and long sessions no longer keep growing in memory once undo history is full (#2066).
- The CLI saves a `.fig` with a rendered thumbnail and replaces the file only once it is fully written, so a failed save keeps the previous file. `openpencil export -f pdf` no longer fails with "DOMParser is not defined", PNG export works on Windows, `--page-id` reads that page of the running app, and the CLI packages load under Bun 1.3 again (#1397).
- Large documents open and stay open: pages with a layer of more than about 120,000 direct children no longer overflow the stack, a document still opening in a background tab no longer fails with "The operation was timed out" (#2099), switching pages in a large `.fig` no longer freezes the editor (#2093, #2095), and reloading a large document after its file changed on disk no longer crashes the tab. A document whose page fails to draw reports the failure instead of closing its tab (#2070).
- A document opened from a `.fig` file keeps a recovery copy of its unsaved edits while autosave is off, so a crash no longer loses them, and on macOS the desktop window loads the editor again when WebKit ends its page, instead of staying blank (#2037).
- In browsers: Safari keeps each tab on its own document, where after a few tab switches every tab showed the one before it; a document opened from a link saves with Cmd+S and is covered by crash recovery; saving falls back to a download when the browser will not write to the chosen file; and requests to Cloud, the model catalog, and font downloads no longer wait forever on a server that doesn't answer.
- Desktop app: on Linux, Backspace and letter keys type into comments and text fields instead of running menu commands, so Backspace no longer deletes the selected layer while you type; and the app no longer exits at startup on Wayland with the NVIDIA driver and older WebKitGTK. On Windows, documents are named by their file, not their whole path, and on Windows and Linux the Software Update window no longer shows the editor menu bar (#1230). Links in chat replies open in the browser instead of showing "shell.open not allowed", and View → Variables… opens the variables dialog.
- Keyboard shortcuts follow the letters printed on QWERTZ, AZERTY, and other Latin layouts, so Cmd/Ctrl+Z undoes on a German keyboard, and keep their key positions on non-Latin layouts (#1844). Mod+S saves while editing text, and ⌘J opens the AI chat while the panels are hidden.
- The canvas view stays put: hiding and showing the UI or panels keeps the drawing where it is instead of restarting or shifting it (#2122), a sideways two-finger swipe pans instead of going back in the browser's history, and the canvas draws sharp at any panel width (#1774). Panel fields show fractional values to two decimals instead of the raw value a `.fig` file stores (#1905, #1923).
- Undo marks the document saved again when it returns to where it was saved, including after edits inside a component or by an AI agent (#1822, #1910), and undoing a duplicate, a layers panel drag, or a reorder inside a slot takes one step instead of two (#2143).
- Panels and pickers: removing a fill, stroke, or effect keeps each remaining item's variable binding on that item; Escape closes a colour picker and keeps what was changed, and each drag in a picker is one undo step (#1437); and double-clicking a layer's expand arrow, lock, or visibility button no longer starts renaming it (#2246).
- In a shared room, comments, replies, review statuses, and file settings that several people change at once all keep their changes instead of one replacing the others, and enabled libraries and the document's color space reach everyone in the room.
- Interface: accent-colored text meets WCAG AA contrast in both themes (#2166), browsers set to Chinese open the app in Simplified Chinese, the interface draws in Inter on systems without it installed, and saving an API key while the system credential store is locked explains how to unlock it (#1925).
- AI chat: Claude Code, Codex, and Gemini CLI chats end when the agent finishes its turn instead of staying busy, show their OpenPencil tool calls with results instead of as failed, and start the agent in a folder of OpenPencil's own instead of your home folder. Off and Minimal thinking no longer fail on OpenRouter models that always reason, Claude models through OpenRouter mark the prompt for caching, and tool images reach MiniMax and OpenAI-compatible models as images instead of Base64 text.

### Performance

- Progressive rendering settles a changed canvas in tens of milliseconds instead of over a second and keeps exact tiles on screen while panning. Adding, removing, or moving a layer on a large page renders only the tiles it touched, and resizing the canvas renders only the newly exposed edge (#1753).
- Pages with thousands of text layers draw faster, typing into a page of tens of thousands of layers no longer stalls at every keystroke, laying text along a path is about 50 times faster, and shadows of frames whose layers stand apart, as in rows of cards, render about four times faster.
- Opening a `.fig` reads its record index up to 1.7× faster and decompresses about 3× faster with Zstd; large pages load about 15% sooner, and pages with many instances about a quarter sooner (#2104, #2116). It also needs less memory: each image is kept once instead of twice, only the active page is prepared, and switching to a page loads only the component sets its instances use.
- `openpencil export --node`, `eval`, and `tool call` with `--page` or `--page-id` load only the page they need, so on a 24-page file with 240,000 layers a call takes about 3 seconds instead of 30 (#1988).
- Switching pages is faster on large documents, deleting, hiding, or reordering a layer no longer lays out every auto layout frame on its page (#2128), and switching a variable mode lays out bound auto layouts once: on a frame of 1,600 bound cards, from about 36 seconds to under 0.1 seconds.
- AI and MCP agents edit properties in documents of any size: a one-property edit takes milliseconds instead of seconds on large files and is no longer refused above 10 000 layers (#1866). Undo history holds about a quarter of the memory in long agent sessions (#2037).
- Saving a large document on desktop hands its bytes to the native file writer as binary chunks instead of spending minutes encoding them as JSON. Joining a collaboration room on a large document is much faster and uses far less memory.
- The editor downloads and compiles CanvasKit once instead of twice and no longer downloads AI provider code at startup, the web app's offline cache is about 9 MiB smaller, and the desktop app binary is about a third smaller on macOS arm64.

### Security

- A coding agent the app starts, or any MCP client, gets a token that opens only MCP sessions, where the server's tool switches, file root, and "Share only the selection" apply, instead of the server's own token, which also opened `/rpc`, `/files`, and the app's socket; requests sent over the socket now keep to the selection too (GHSA-6r2v-cq7x-fvh6).
- Opening, dropping, or pasting HTML as layers, and previewing HTML in the Code tab, no longer runs scripts the markup carries, such as an image's `onerror`: the browser lays it out in a frame that runs no script (GHSA-x4rx-8c38-9hw8). The one exception is File → Open from URL… in the desktop app with the page's scripts allowed, which runs them in a hidden private window before reading what they built.
- On desktop, the app's window can no longer write to the folders it looks for coding agents and its own companions in, such as `%LOCALAPPDATA%\agy\bin` on Windows, so nothing it runs could have been put there from inside the window (GHSA-x4rx-8c38-9hw8).

## 0.16.0 — 2026-10-14

OpenPencil 0.16 adds comments, shared rooms with voice calls and agents you can follow, slots, component properties, and components that behave like real controls in Preview, plus shader fills, a Lint tab, variable modes on layers, a pencil tool, and Vue and React code in the Code tab. `.fig` files open and save much closer to Figma, saving only what an edit changed, and selection, pasting, auto layout, text, and trackpad navigation follow Figma. The desktop app needs macOS 13 or later, and `openpencil-mcp` must be updated together with the app.

### Breaking changes

- The desktop app requires macOS 13 or later; the web app supports Chrome 111, Edge 111, Firefox 128, and Safari 16.4 or later.
- Shared rooms record the layer tree in a new format, so people on this version and on earlier versions can no longer join each other's rooms. A room this browser saved with an earlier version converts when you open it again.
- Update `openpencil-mcp` together with the app: the app renders `render` JSX itself and no longer accepts the pre-rendered tree earlier versions send. AI and MCP tools reject arguments they do not declare: `defineTool` from `@open-pencil/core/tools` takes a `v.strictObject` input. `close_file` fails on unsaved changes unless `unsaved` is `"save"` or `"discard"`, and `diff_create` and `diff_show` patches list JSX attributes such as `-rounded={8}`, with `diff_show` taking `attributes` instead of a JSON `props` object, so patches in the old format no longer apply. `openpencil documents` is now a command group: list open documents with `openpencil documents list`.
- `design_to_tokens` writes CSS custom properties named from each variable's code syntax or Tailwind namespace: its `tailwind` format is a Tailwind v4 `@theme`, the `json` format is removed, aliases stay `var()` references, and non-default modes go under their condition (`[data-theme="dark"]` by default).
- A paint's `gradientTransform` follows Figma's convention everywhere, so gradients made in OpenPencil before this release draw differently. Build gradients with `linearGradientTransform` and `ellipticalGradientTransform` from the new `@open-pencil/scene-graph/gradient`, where `isGradientFill` and `GradientFillType` moved from `@open-pencil/core/geometry`; `linearGradientEndpoints` is removed.
- `.fig` files store colour-variable bindings in Figma's `colorVar`. A paint bound through the old `colorVariableBinding` field, which only OpenPencil wrote, reopens unbound. `VariableBinding`, `colorVariableBinding`, `encodeNodeChangeWithVariables`, `encodePaintWithVariableBinding`, and `encodeVarint` are removed from `@open-pencil/core` and `@open-pencil/core/kiwi`.
- `computeImageHash` from `@open-pencil/core` and `@open-pencil/scene-graph` returns the hex SHA-1 of the bytes, the name Figma gives an image, instead of an OpenPencil-only hash of the same length. New images are stored under that name, so `.fig` files and the Figma clipboard carry it as it is; images in documents saved before keep their names.
- In scripts, a text node's `fontSize`, `fontName`, `fontWeight`, `fills`, `letterSpacing`, `lineHeight`, `textDecoration`, `textCase`, `textStyleId`, and `fillStyleId` read `figma.mixed` while its characters differ, as in Figma, and setting one restyles every character. `fills` is typed `readonly Fill[] | symbol`, so scripts that index it narrow it first.
- Design JSX moved from `@open-pencil/core` to the new `@open-pencil/design-jsx` package. Import elements, helpers, variables, `JSX_REFERENCE`, `buildComponent`, `sceneNodeToJSX`, and `selectionToJSX` from there; `@open-pencil/core` and `@open-pencil/core/design-jsx` keep only `renderJSX` and `renderTree`, `renderTreeNode` is removed in favor of `renderTree`, and the `@open-pencil/core/io/formats/jsx` subpath is gone.
- JSX export writes only OpenPencil JSX: `JSXFormat` and `JSXExportOptions` are removed, and Tailwind JSX comes from `sceneNodesToTailwindJSX(graph, nodeIds)` in `@open-pencil/dom-css` or `@open-pencil/dom-css/export`. `@open-pencil/dom-css` no longer requires `@open-pencil/core`, and `exportHTMLBundle` takes a font resolver in `fonts` instead of `'assets'`; build one on `exportWebFontFaceAssets` from `@open-pencil/core/text/web-font/assets` to keep font files in standalone exports.
- Shared primitives moved to `@open-pencil/scene-graph`: color conversion and management to `/color`, text and layout direction to `/text-direction`, `randomHex`, `randomInt`, and `randomIndex` to `/random`, `fractionalPosition` to `/order-keys`, and `@open-pencil/scene-graph/layout-guides` is now `/layout`. `@open-pencil/core/bytes` is removed in favor of `js-base64`; the `@open-pencil/core` root exports are unchanged.
- `SceneNode` has new required keys `textParagraphs`, `listSpacing`, `paragraphSpacing`, `paragraphIndent`, `hangingList`, `targetAspectRatio`, `isExposedInstance`, `strokeWeight`, `strokeAlign`, and `booleanOperation` (which may be `undefined`), so code that builds `SceneNode` objects itself must include them. `Stroke` extends `Fill`, so every stroke states a paint `type`, usually `'SOLID'`.
- `SceneNode.primaryAxisSizing` and `counterAxisSizing` are `AxisSizingMode` (`'FIXED' | 'HUG'`): fill is stored on the child, as `layoutGrow` and `layoutAlignSelf: 'STRETCH'`, as Figma stores it. Read and change per-axis sizing with `layoutSizing`, `layoutSizingOptions`, and `layoutSizingUpdates` from `@open-pencil/scene-graph`.
- `.fig` reading moved to one reader. `importNodeChanges` and `importClipboardNodes` are replaced by `parseFigFile` and `parseFigmaClipboard`, `populateLazyFigImportRoots` and `populateAllLazyFigImportRoots` by `populateFigPage` and `populateAllFigPages` from `@open-pencil/core/io/formats/fig`, and `populateAndApplyOverrides` by `interpretInstance` with `materializeInstance`; `assertFigPackageReady()` is gone and `FIG_PACKAGE_STATUS` reads `document-reader`. `.fig` export takes text shaping from a runtime: `buildDerivedTextDataV4` is removed, `sceneNodeToKiwi` needs the `runtime` that `withFigExportRuntime(graph, canvasKit, write)` passes to its callback, and `FigNodeChangeExportRuntime` takes `shapeText(node)` instead of `getGlyphOutlineMetrics`.
- OpenPencil's plugin-data keys are defined once in `OPEN_PENCIL_PLUGIN_DATA` from `@open-pencil/scene-graph` and read or replaced with `readPluginData` and `withPluginData`. `@open-pencil/fig/node-change` drops `OPEN_PENCIL_PLUGIN_ID` (now in `@open-pencil/scene-graph`), the `*_PLUGIN_KEY` constants, `upsertPluginData`, `removePluginData`, and `getOpenPencilPluginValue` in favor of `readNodeChangePluginData`; `SourceLibraryPublication` moved to `@open-pencil/scene-graph` and `SOURCE_LIBRARY_PUBLICATION_PLUGIN_KEY` is gone.
- Every process mints layer, variable, and collection IDs in a random session, so `generateId()` no longer starts at `0:1` in the CLI, MCP, or scripts. Code that needs fixed IDs calls `setIdSession`, which now returns the previous session, or passes the `SceneGraph` its own generator (#770).
- Editor state gains required `canvasVersion`, which the canvas redraws on (call `requestRender()` instead of bumping `sceneVersion`), `shapeHandleHover`, and `selectionTheme`, which replaces `RulerTheme.label`. `remoteCursors` is now `presenceCursors` (`PresenceCursor[]`, each with a `kind` of `'person'` or `'agent'`), and the `Tool` type, `EDITOR_TOOLS`, and `TOOL_SHORTCUTS` include `'COMMENT'` on <kbd>C</kbd>.
- Canvas and constants APIs changed: `SceneGraph.hitTestFrame` is now `hitTestDropTarget`, `adoptNodesIntoSection` is now `adoptCoveredLayers`, and `SkiaRenderer.hitTestFrameTitle` no longer takes selected IDs. `SkiaRenderer.buildParagraph` returns a `TextLayout` that draws with `draw(canvas, x, y)`. `AUTO_LAYOUT_BREAK_THRESHOLD`, `CORNER_ROTATE_ZONE`, `getDefaultCanvasBgColor`, and `CANVAS_BG_COLOR_DARK` are removed: the selection's resize and rotation zones are `TRANSFORM_ZONE` and `transformZoneAt` in `@open-pencil/core/geometry`, which also owns the `HandlePosition` and `CornerPosition` types, `SECTION_DEFAULT_FILL` is replaced by `SECTION_DEFAULT_FILLS`, and new pages use `PAGE_DEFAULT_BACKGROUNDS`, both keyed by interface theme. Icons come from an `IconProvider`: `fetchIcon`, `fetchIcons`, `searchIcons`, `searchIconsBatch`, and `clearIconCache` are replaced by the default `iconify` provider, `createIconifyProvider()`, and `placeIcon`, and `VectorizedPath` from `@open-pencil/core/vector` replaces `clipNetworks` with `clips`.
- `@open-pencil/vue` composables act on the whole selection: `useStrokeControls` and `useEffectsControls` no longer take a node, `useTypography` edits every selected text layer and its `weights` (also the `TypographyControlsRoot` slot prop) is a computed list of the families' weights, read with `.value`, and `usePosition` reports `x`, `y`, and `rotation` as Figma's panel does. `useCanvasInput` returns `autoLayoutValueEdit` with `updateAutoLayoutValueEdit`, `commitAutoLayoutValueEdit`, and `cancelAutoLayoutValueEdit` in place of the padding-only `autoLayoutPaddingEdit` and its functions; the edit names its `field` (a padding or `itemSpacing`), and `autoLayoutValueAnchor` places its editor. `useVariables().collections` returns copies and `addVariable` returns the new ID; `useVariablesEditor`, `useVariablesTable`, `useVariablesDialogState`, and the `@tanstack/vue-table` dependency are removed. `useFlatReorderDrag` takes `operations` and `onCombine`, and the `updates` messages replace the system update dialog strings with the Software Update window's.

### Added

- Comment on designs, as in Figma: the **Comment** tool (<kbd>C</kbd>) pins threads to layers, with replies, resolving, rich text, and a searchable, filterable list in the sidebar. Comments are saved in the `.fig` file, so they travel through storage and shared rooms, and scripts, the AI chat, and MCP clients read, add, reply to, and resolve them.
- Be in several shared rooms at once, each in its own tab and syncing in the background, and talk with the people in a room in a peer-to-peer voice call from the headphones beside the avatars. Join from Home with **Join room…** or a pasted link, open a browser room in the desktop app with **Open in desktop app**, and join right away under a generated name such as *Teal Fox*. Everyone in a room sees and edits the document's variables and the overrides of its instances.
- Follow collaborators and AI agents: avatars count each person's agents and show what they are doing, clicking follows them, and your own agents are followed while they work. Agents from the AI chat, ACP and Pi harness chats, and MCP clients show labeled cursors at the layers they touch and leave the canvas when their reply ends, and the Pages panel and command palette show who is on each page. The command palette also lists recent pages and **Go to page…**.
- Create and fill slots, as in Figma, from the canvas, the properties panel, scripts, and AI and MCP tools: slots have names, limits, and preferred components, instances show each slot as Default or Modified, and **Reset slot** brings back the component's content.
- Create and edit component properties and variants from the properties panel, as in Figma (#847): link text, visibility, and swapped components to text, boolean, and instance swap properties, expose nested instances, reorder properties, and turn a component into a set with **Add variant**.
- Make components behave like real controls: the Behaviour section turns a component or set into a Button, Switch, Checkbox, Slider, Tabs, Text field, or another of 15 Reka UI-style controls, and **View → Preview** (<kbd>⌥</kbd><kbd>⌘</kbd><kbd>↩</kbd>) lets you use them live without changing the document, drawn as the canvas draws them, in its variable modes. Scripts, AI and MCP tools, and design JSX build them too.
- Fill layers with shaders from the open-source [`shaders`](https://shaders.com) library: the fill picker's Shader tab stacks effects with generated controls and takes presets copied from shaders.com. The canvas shows the first frame and preview plays it where WebGPU is available; `.fig` files and the Figma clipboard keep the frame as an image and the shader's preset, so Figma still opens them.
- Apply a variable mode to layers and pages from Appearance, or the Page section with nothing selected, as in Figma: choose Auto or a mode for each collection the layers use. Layers set to a mode show it after their name in Layers.
- Draw freehand with the pencil tool (<kbd>⇧</kbd><kbd>P</kbd>): strokes become smoothed, editable vector paths, with <kbd>Shift</kbd> for straight lines, as Figma's pencil does.
- Bulleted and numbered lists in text, as in Figma, with nesting, list and paragraph spacing, indents, and hanging markers, set from the Typography section or with <kbd>⇧</kbd><kbd>⌘</kbd><kbd>8</kbd> and <kbd>⇧</kbd><kbd>⌘</kbd><kbd>7</kbd>. Lists round-trip through `.fig` files, the Figma clipboard, HTML, design JSX, and scripts.
- Style selected characters while editing text, as in Figma: the Fill and Typography fields show and change the selection, and any range of characters keeps its own case, link, text and fill styles, and variable bindings. The canvas draws each range in its own case, `.fig` files and the Figma clipboard keep them, apart from font weight bindings, and HTML, Tailwind, Vue, and React exports keep character styles, links as `<a href>`, cases as `text-transform`, and lists; HTML import reads them back. Scripts style ranges with `getStyledTextSegments` and the `getRange`/`setRange` methods, including `getRangeTextCase`, `getRangeHyperlink`, `getRangeTextStyleId`, `getRangeFillStyleId`, and `getRangeBoundVariable` with their setters, and the text's `hyperlink`. Design JSX writes `<Span>` and `<Paragraph>` with decoration style, colour, thickness, offset, skip ink, `textCase`, and `href`.
- Edit shapes on the canvas, as in Figma: gradient end points and stops while a gradient's picker is open, corner radius handles on rectangles, polygons, and stars, a polygon's or star's point count and inner ratio, also in the properties panel, and auto layout padding and gaps, which open for editing on a double-click.
- Switch a frame, group, or section to another of them from the layer type menu in the properties panel header, as in Figma. A frame becomes a group that keeps its layers, effects, and opacity and fits them; a group becomes a frame of its bounds that clips. A frame or group on the page or in a section becomes a section that keeps its fill, strokes, corners, and layers where they are, and a section becomes a frame.
- Lock a layer's aspect ratio beside its width and height, as in Figma; the lock survives `.fig` files and the clipboard and is available in the plugin API.
- Show the pixel grid when zoomed in, toggled with **View → Pixel Grid** or <kbd>⇧</kbd><kbd>'</kbd>, and snap moves, resizes, and drawing to whole pixels with **Snap to Pixel Grid** (<kbd>⇧</kbd><kbd>⌘</kbd><kbd>'</kbd>).
- Figma's navigation keys move through layers and the document: Enter selects children, or opens a selected vector's path for editing, Shift+Enter or \ selects the parent, Tab and Shift+Tab select siblings, N and Shift+N zoom to the next or previous frame, Page Down and Page Up switch pages, and Shift+0 zooms to 100%.
- Rearrange auto layout as in Figma: drag several layers along a row or column as one block, move a layer one slot with the arrow keys, take it out with **Ignore auto layout**, and see the layout's children outlined on hover.
- Edit several layers at once: a multi-selection gets Layout, Typography, corner radius, and stroke sections, plus **Selection colors**, which recolours a colour everywhere it is used. The layout guides of several frames list and edit together while they match, and Add gives each frame one new guide.
- Check designs in the new Lint tab: issues are grouped by rule, marked on the canvas and in the Layers panel, and many have one-click fixes such as binding colours to matching variables. `openpencil lint --fix` and the `lint` and `lint_fix` tools apply the same fixes outside the app.
- Edit variables in a redesigned variables dialog: collections and groups in a sidebar, search across names and values, inline editing, drag to reorder, multi-select, CSS names and expressions, per-mode conditions written in plain words, and a live stylesheet preview. Collections copied from a library are marked, with a warning on variables Figma won't show.
- Import and export variables, text styles, and effect styles as W3C design tokens, in the shape Figma imports, from the variables dialog, by dropping `.tokens`, `.tokens.json`, or `.resolver.json` files on the editor, with `openpencil tokens --format dtcg`, and with the `import_design_tokens` tool. Copy variables as CSS or a Tailwind v4 theme, or print them with `openpencil tokens`.
- Insert icons from Iconify's open-source sets with an icon picker in the toolbar, Object menu, and command palette. Placed icons keep their name, so the Icon section can swap or recolour them, and exports write them as icons.
- See the selection as a Vue or React component in the Code tab, styled with CSS or Tailwind, and see which layer the cursor's element draws, with design issues underlined in the code.
- Export components to Storybook with `openpencil export -f storybook`: one story file per component for React, Vue, or HTML, with variant controls, and with `--framework vue` or `--framework react`, working Reka UI or Radix UI components (#727). Export HTML and Tailwind JSX from the app and the CLI (`-f tailwind-jsx`), with vector shapes as inline SVG, and choose PPTX in the Export panel.
- Open a `.fig`, `.pen`, or other supported document by dragging it onto the window, paste SVG markup copied as text, such as Figma's Copy as SVG, and open HTML files in CLI commands such as `openpencil tree` and `openpencil convert`.
- Save the open document to cloud storage with **File → Save to storage…**; the tab stays bound to the stored copy, so Save and auto-save write to the bucket. A new Cloud Storage guide covers setup, and Settings → Cloud storage offers the OpenPencil Cloud waitlist.
- Set up AI in a few steps with guided setup: on first launch, pick a coding agent on this computer, an API account, or a local server. The desktop app installs or updates agents, adapters, the MCP server, and the Harness companion with one click, through Bun when Bun installed them, tests each connection, and proposes models; where npm's global folder needs administrator rights, setup says so and offers the `sudo` command, Bun, or a prompt for your agent. The MCP server and Harness companion print their version with `--version`; sign in to OpenRouter instead of pasting a key.
- Choose how much an AI model thinks for each message, from Off to Extra high, attach images by dropping them on the chat, and watch designs appear on the canvas while direct providers stream JSX.
- Review and undo AI edits from the chat: each tool call shows a summary, its input and output, and a before-and-after image with a JSX diff. Revert a reply's edits, restore them, regenerate the last reply, retry a failed message, or edit and resend it; undoing an edit tells the AI on the next message. The conversation menu saves a chat's trace as a JSON file, with every message, reasoning step, tool call, and request.
- Control the running app from the CLI and MCP: `openpencil documents`, `undo`, `redo`, and `settings`, the matching MCP tools, `openpencil tool list`, `describe`, and `call` to run any MCP tool from the shell, and `openpencil diff` with the `diff_visual` and `diff_apply` tools to compare and replay changes. Share only the selected layers with MCP clients from **Settings → MCP → Local server** or `OPENPENCIL_MCP_SCOPE=selection`.
- Diagnose failures from **Settings → Diagnostics**: errors, failed AI chats, and broken tool calls are recorded with scrubbed messages and stacks, filterable, copyable with the app version, and saved as a JSON file.
- Choose an accent color in **Settings → General → Appearance**, and customize the toolbar in **Settings → Toolbar** or from its right-click menu: hide, reorder, and regroup tools on desktop and mobile.
- Official builds send one anonymous ping a day, with the app version, operating system, architecture, desktop or web, and whether usage stats are shared, and no ID; turn it off in Settings → Privacy or with `OPENPENCIL_TELEMETRY=0` or `DO_NOT_TRACK=1` in the desktop app's environment. Usage stats (launches, file formats opened and exported, and which AI provider answered) are sent only after you agree in a one-time prompt after the welcome screen. The [privacy page](https://openpencil.dev/overview/privacy) lists every field.
- Use more of the Figma plugin API: `instance.swapComponent()`, `detachInstance()`, `figma.getNodeByIdAsync()`, `getMainComponentAsync()`, and an instance's `overrides` with `resetOverrides()`. OpenPencil's own `openpencil` script global adds comments and controls.
- Write design JSX with more of the document: `visible`, `locked`, `constraints`, `italic`, full stroke props, and component properties set by name on `<Instance>` (#750). JSX export writes them back with every fill, effect, mask, and variable binding, and TSX can use `@open-pencil/design-jsx` as its JSX import source.
- New SDK entry points: pass an ID generator to `new SceneGraph()`, place pasted content with `resolvePasteTarget` from `@open-pencil/core/editor`, compute Flatten and Outline stroke with `flattenNodesToVectorProps` and `outlineStrokeNodesToVectorProps` from `@open-pencil/core/canvas`, import `designDocumentToSceneGraph` from `@open-pencil/dom-css/scene-graph` in browser builds, and tell `FontManager.setBundledFontLocator()` where a bundler put the fonts from the new `@open-pencil/core/assets` export.
- New npm packages: `@open-pencil/design-jsx` for writing and exporting design JSX, and `@open-pencil/emit`, which it and the exporters use to print source code.
- openpencil.dev opens on live editor demos of design, AI, code export, the CLI, the SDK, and collaboration, in every docs language, with a short roadmap, and a download page offers the installer for the visitor's system and lists every installer with Homebrew and the web app.

### Changed

- Selecting, dragging, drawing, duplicating, and pasting follow Figma: clicks select a top-level frame's direct children and double-clicks go deeper, a click up to 3.5 screen pixels outside a shape selects it, a click on a section's empty area selects the section, dragged layers land in the frame under the cursor, groups and locked frames never take a drop, and Space, Shift, and Control change how a drag reparents. A layer leaves auto layout once its edge is about 5 px past the frame instead of after the cursor travels 96 px, and a duplicate is stacked directly above its original.
- A selected layer resizes and rotates where Figma's does: every edge resizes along its whole length within 7.5 px outside it and up to a tenth of the side inside it, corners within 7.5 px, and the area outside a corner within 16 px rotates; a frame's name takes a press before rotation but not before resizing. A selection draws Figma's four corner handles, without the edge midpoints, and layers under 10 px on both sides show no handles or size label.
- Pasted layers keep how they were turned and flipped on the canvas, as in Figma, and land where Figma puts them: layers copied out of a frame or section keep their offset from its box, move into the frame only when they start past its far edge or miss it, and paste back where they were when nothing is selected, or in the middle of the view when that place is out of view.
- Trackpads and mouse wheels pan and zoom the canvas as in Figma: a two-finger pan moves the canvas twice as far, up to 120 px per scroll event, a pinch zooms as far in the desktop app and Safari as in other browsers, also over Preview's controls and comment pins, and on Windows each mouse wheel notch pans 16 px, speeding up to 120 px when notches come less than 50 ms apart.
- Layers move and turn as in Figma, on the canvas and in scripts: the properties panel shows X and Y of a turned layer's box and a counterclockwise rotation, children of groups report positions in their container, and groups and booleans refit to their contents.
- New layers, pages, and sections look as in Figma: white frames that clip, #D9D9D9 shapes, black 1 px lines, theme-aware page backgrounds and sections, numbered names such as "Rectangle 2", and Figma's results for Group, Frame selection, Create component, booleans, and Combine as variants.
- Tool shortcuts and cursors follow Figma: Section moves to Shift+S and Frame also answers to A, and the pen, comment, and hand tools show their own cursors, with the hand closing while panning.
- The font weight list offers only the weights the text's family has, as in Figma. Switching family keeps the weight and italic where the new family has them, otherwise the nearest weight with the same slant.
- The Layout guide section follows Figma: each guide is a row with a summary such as "5 columns" or "Grid 10px" that switches between grid, columns, and rows, and its settings open from the row's icon with Count, Type, Width or Height, Margin or Offset, Gutter, and Color fields. The section now sits after Selection colors.
- A layer keeps its stroke weight and alignment without strokes, as in Figma, and strokes take the same paints fills have, including gradients and images (#797).
- Layers inside components and instances are outlined in purple, and bound variables show as a neutral chip instead of purple text.
- Import SVG as editable layers, as pasting into Figma does: groups, one vector per shape, text layers, and clip path groups instead of one merged vector (#734).
- The plugin API follows Figma inside instances: it refuses to move, rotate, constrain, or mask a layer an instance takes from its component, or to change a vector's path there, with Figma's errors, while slot content stays editable, and setting a layer to the value it already has makes no override. `setProperties` switches an instance's variant, alongside its other properties, and fails without changing anything when no variant has the values; `resize` places a frame's layers by their constraints while `resizeWithoutConstraints` leaves them; a new frame or component hugs along its main axis once auto layout is on, and `resize` fixes a hugging auto layout frame's size.
- Popovers, menus, selects, and pickers share one look and motion, selects open over their field, every section adds and removes items with + and −, and variables, styles, and swap components come from one searchable list. Menus taller than the window scroll.
- **Settings…** (<kbd>⌘</kbd><kbd>,</kbd>) is in the **OpenPencil** menu on macOS and at the end of the **File** menu elsewhere, instead of under **View → Preferences**.
- The demo at `/demo` is a tour of one player card in eight chapters stacked on one canvas, each showing one thing with a numbered card that says what to try and draws the piece of the app to click: preview, the artwork slot, the controls' behaviours, the theme's modes, shader fills, the Code tab, Lint on a card with planted issues, and sharing and opening your own files. It opens instantly, built ahead of time, on the first chapter, and follows the app's light or dark theme. The welcome dialog on first launch offers it next to AI setup, and **File → Open the Tour** opens it any time.
- The desktop app shows updates in a Software Update window with formatted release notes and cancellable download progress (#743). On macOS and Linux you choose when to restart, and restarting asks about unsaved documents first.
- Design lint reports far fewer false positives, checks touch targets against WCAG 2.2 AA in the Recommended preset, asks 3:1 contrast of large text as WCAG AA does, and reports unbound colours and off-scale spacing as suggestions.
- HTML and Tailwind export write variable-bound values as their tokens, such as `var(--color-primary)` or `bg-primary`, and Tailwind JSX uses the same class mapping as Tailwind HTML.
- The AI chat starts with comment, variable, lint, page, and image export tools on, keeps working on the page where it started, and recommends the latest models, with Claude Sonnet 5.5 and GPT-6.1 Sol as the new defaults. Saved profiles keep their model.
- Settings → MCP shows the local server in the desktop app and WebMCP in the browser, where each works, and Tool access lists the local server's tools while it is stopped.
- Invalid tool arguments from the AI chat, CLI, or WebMCP name the tool and list every problem with its location.
- Run Pi with the providers and default model you signed in to in the Pi CLI, and see what to fix when its Harness companion or MCP server is missing or out of date. Codex install instructions point at `@agentclientprotocol/codex-acp`, which replaces `@zed-industries/codex-acp`.
- `get_selection` returns the selected layers with their direct children by default and takes a `depth`, and `openpencil eval` prints the value of a script's last expression.
- Opening a share link opens the room in its own tab, so an open document is never changed, and leaving a room keeps its file as a local copy.
- Text in both themes meets the WCAG AA contrast ratio of 4.5:1.
- The Linux AppImage no longer bundles `xdg-open` and relies on the system's `xdg-utils`.

### Fixed

- Instances follow their component as in Figma: style overrides from `.fig` files survive component edits, every field an instance does not override follows the component, restructured component layers move their instance copies with overrides, and properties set on nested instances show and stay set when pages load on their own (#849). Resizing an instance no longer turns its layers' sizes into overrides, copies that size themselves to their content keep their size through component edits and reopen at their saved size, and a path edited in a component reaches its instances, scaled with each copy.
- Save `.fig` files that open correctly in Figma: overrides beyond text and fill colour, exposed nested instances, slot content, blend modes, bound variable values, variable metadata, fill-sizing, ordering keys, and stable layer IDs (#890). An opened `.fig` stays unchanged until edited, saves before its first edit, and saves variable-only edits.
- Saving an opened `.fig` file writes only what an edit changed in a layer or variable and keeps the rest as Figma saved it, including data OpenPencil does not model, an instance's library link and saved overrides, and text's letter spacing in percent and font names. A variable's new value reaches every layer that uses it, through an alias too, variables that alias library variables still point at the library, and a collection's modes keep their order in Figma.
- Shared and library styles survive `.fig` files: the properties panel shows the styles layers use in opened files, styles made in OpenPencil save as styles and reopen, layers that use a library style keep it in Figma, and a style an instance has cleared stays cleared.
- Figma shows images in `.fig` files OpenPencil writes, stored under the SHA-1 of their bytes, the only name Figma reads. Instances pasted into Figma keep their names and no longer carry their component's library identity, and fill and stroke bindings to variables made in OpenPencil survive the paste as remote variables.
- Importing design tokens adds them to the file's own collections, never to a collection copied from a library, where Figma did not show them.
- `.fig` files whose text content is bound to a number or boolean variable open instead of failing with "Unsupported variable expression STRINGIFY", and saving keeps the binding (#1110). Rounded points in imported vectors keep their own corner radius and join, layout guides save, show as columns or rows, and draw an Auto count as Figma does, and a file's thumbnail shows its page's own background.
- Showing or hiding a layer of an instance that a boolean component property drives sets the property, as in Figma, so every layer it drives follows.
- Text saved to `.fig` or copied to Figma keeps its wrapping, alignment, line height, ligatures, and decorations there (#914), and shows there when drawn in a fallback, missing, or variable font, truncated, or with an empty line. Auto line height stays auto when `.fig` files are opened and saved, and a pixel line height shorter than the font opens as set.
- Lines of text that mix font sizes or line heights are spaced as in Figma: each line is as tall as the tallest line height on it, with its largest font centred in it, instead of stacking the tallest parts of every style on it.
- Auto layout behaves as in Figma: Fill children in Hug frames keep their size, frames from `.fig` files reflow when edited, absolute children follow constraints, Hug frames grow while typing, a row that hugs its height around a stretched layer keeps it in Figma, and undo puts back everything an auto layout change moved.
- Draw like Figma: gradients from Figma files and pastes no longer run backwards, blurs and shadows use Figma's falloff, masks apply their opacity and blur, layers masked by a group show, polygons and stars keep their rounded corners, point count, and inner ratio, also when copied to Figma, and the corners of a stroked path take its join, with caps only at its ends.
- Underlines and strikethroughs follow the font's metrics and Figma's styles, outlined or flattened text keeps its glyph positions, text on a path turns each character along the stretch it covers, and fonts load reliably: styles of variable fonts and macOS font collections, CJK and Arabic fallbacks, and a clear notice for unsupported outlines such as PingFang (#746, #752).
- Undo covers more: hiding, locking, renaming, and moving layers to another page, and layers MCP clients, the CLI, and AI chat create, delete, or move, including on other pages and in variables. Hiding or locking several layers is one step, undo and redo work while a colour picker is open, and undoing back to the last save shows the document as saved.
- The pen tool redoes a path with its points, fill, and stroke, Escape keeps the path drawn so far, and the distance for closing a path no longer changes with zoom. Path editing closes when its vector is deleted or another document opens, and editing a vector's points no longer leaks memory.
- Dragging a layer down the layers panel drops it where the line shows, and moving a layer into a frame or group from the panel keeps it where it's drawn on the canvas.
- Opening a page also loads the pages holding the component sets its instances use, so the variant picker can switch to any variant of a set kept on a page not opened yet.
- Import HTML and CSS laid out as a browser lays it out, with correct shadows, borders, and `box-sizing`, in `openpencil import`, the app, and the Code tab's preview (#788).
- Import SVG files with an XML declaration or a byte-order mark, `fill-opacity`, `stroke-opacity`, open filled subpaths, and stroke caps and joins that survive saving. SVG export, and the drawings built on it, draw a vector's open strokes beside its filled regions.
- Design JSX lays out `justifyContent`, `alignItems`, grid `repeat()` tracks, fill sizes in grids, and `box-shadow` lists as written, applies props it used to ignore, reports bad gradient arguments, warns about ignored paint and effect options (#736), and keeps line breaks when exporting multi-line text.
- HTML export keeps grid layouts, rotation, every shadow and blur, flex grow, right-to-left direction, sections, and the positions of layers outside auto layout, declares `box-sizing: border-box`, and names a JPEG, GIF, or WebP image fill by its own type.
- The plugin API reads and writes `lineHeight`, `letterSpacing`, effects, paints, page backgrounds, `layoutGrids`, and `componentPropertyReferences` in Figma's shapes, updates geometry and text size immediately, and refuses invalid sizing and component cycles as Figma does (#786). `openpencil eval -o` saves a script's edits laid out, and CLI `eval` and tools measure text in the document they edit; `@open-pencil/core/figma-api` exports `flushPendingLayout` for hosts that save scripts' results.
- AI, MCP, and CLI tools reject arguments they do not take (#977), keep variable bindings through stdio `render` (#830), size groups and booleans to their contents (#738), work on pages other than the one on screen, run XPath queries under Node (#787), judge text contrast by its WCAG ratio (#735), and report failed saves as errors.
- AI chat replies stop cleanly, survive switching pages, accept `eval` results of any shape, use a newly saved API key right away, and keep your message when the chat cannot start. In the desktop app, replies stream and keep going past 30 seconds, a request that cannot reach the provider is retried, and scrolling back to the bottom resumes following. Pi chats start with OpenPencil's MCP tools on Node 22.15 or later, resume cleanly, and stop a reply without losing the session.
- In the desktop app, Select All, Undo, and Redo typed in a text field such as the chat input act on the field instead of the canvas, and other canvas shortcuts no longer reach the canvas from a text field.
- Shared rooms keep one consistent layer tree when people move, reorder, or add layers at the same time (#888, #889).
- Storage keeps working: browser storage saves after Safari suspends a tab, in Private Browsing, and for documents over 127 MiB; crash recovery and autosave run after edits instead of on redraws, which froze Safari; S3 storage works with servers that answer range reads with `200`, such as `rclone serve s3`; and when saved credentials are paused, the home screen offers **Retry access**.
- Memory stays flat during long AI and MCP sessions (#587), image-heavy `.fig` files open without running out of memory (#924), and closing a tab releases its document.
- Show a clear message instead of a blank window when the browser or WebView is too old, and start on macOS 13 with older WebKit (#744).
- Picking an OkHCL colour no longer overwrites a layer's other plugin data, including other plugins' data and its export settings.
- Warnings and errors show in the theme's colors: library update and diagnostics warnings, errors on the home screen and when renaming layers, publishing a library or authoring variants, and chat errors, copy confirmations, and error toasts in the light theme.
- Smaller fixes: layers keep their place when moved into or out of a rotated or flipped parent (#737), the Vue SDK's `CanvasSurface` starts, `.pen` text sizes from its font, whole-step number field drags, ⌘Z after nudges, ⇧-resizing, Paste here in transformed frames, zooming to a fixed level, the font picker's starting position and search order, section and frame titles, tab and menubar overflow, the mobile file menu's labels, tooltips, full hex and opacity values, component set borders at every zoom, the caret in empty text, imported page backgrounds, `.fig` thumbnails in recent files, the canvas context menu closing on a quick second right-click, model pickers in Settings → Models closing while the editor slides in, and screen reader labels.
- Ship the MIT license text in every npm package, with READMEs for `@open-pencil/core`, `@open-pencil/cli`, and `@open-pencil/mcp`.

### Performance

- Open large `.fig` files with a fraction of the memory: the Nuxt UI design kit takes 0.7 GB instead of 2.2 GB, and pages share unchanged component data and JavaScriptCore object layouts.
- Save an edited `.fig` by rewriting only what changed, off the main thread in the browser: the 109 MB Preline UI kit saves in about 3 seconds instead of over two minutes, with about 1.5 GB less memory on large kits.
- Open multi-page `.fig` documents, lay out pages with many text layers and instances, and edit text selections and variables without long freezes or full redraws.
- Joining a shared room is faster: the document a person receives on joining is compressed, about a twelfth of its size before (480 KB instead of 5.7 MB for the demo tour), and edits travel in Yjs's more compact encoding.

### Security

- Limit what the desktop app may write and run: no writes to startup locations, shell profiles, global package folders, or MCP discovery files, and only the exact command lines of supported agents, the MCP server, and the Harness companion.
- Update to Tauri 2.12, which binds large IPC responses to the requesting webview (GHSA-w28w-mhc8-qvjv), and install desktop updates only when the signature names the announced version.
- Evaluate `calc` through `jsep` and an arithmetic allowlist instead of `expr-eval`, which had an unpatched code-execution advisory (GHSA-q9v2-7m5w-4693); `calc` now supports `**` and nothing it does not document.
- Escape layer names and text in JSX and Tailwind JSX export, so document text cannot inject attributes or expressions into `render` and `replace`.
- Validate collaborator cursors and names, clipboard data, component library revisions, and MCP and automation messages before using them, and update `@xmldom/xmldom` to 0.9.12, which fixes quadratic parsing of crafted SVG and XML.

## 0.15.1 — 2026-09-18

### Added

- Configure built-in AI and local MCP tool access independently on a Tool access page, including optional extended AI tools, searchable read-only and side-effect groups, and per-target defaults (#584).
- Set the built-in AI's maximum steps per message in Chat settings, including a custom number, with consistent stopping and remaining-step warnings (#573).
- Open documents and jump to a named layer from `openpencil://open?file=&node=` links, resolving the file against open tabs or a one-time file picker. Path segments match the way the filesystem does: case-insensitively on macOS and Windows, exactly on Linux.
- Open documents and jump to a named layer in the web app from `?file=&node=` links, fetching the file from an `https:` URL without credentials, ignoring the URL fragment, and refusing a document larger than 64 MiB — a ceiling the automation bridge's `openFile` now shares.

### Changed

- Create new documents with the sRGB colour profile, so Display P3 is reserved for documents that declare it.
- Export diagnostics from Settings only, with a retention count you choose. AI requests and tool activity now carry conversation and request identifiers, while chat no longer offers a separate diagnostic log or includes transcript content.
- Replace the demo's legacy reference page with a component library on the first page, including component sets, linked instances, component properties, and the variable collections, and show the standard canvas loading overlay and tab indicator while it is generated instead of an empty canvas.

### Fixed

- Store colours edited in the colour picker in the document's colour profile, and convert them on the way to the display, so a Display-P3 document no longer looks different on an sRGB display than on a wide-gamut one.
- Keep Display-P3 documents rendering correctly in wide gamut where the browser supports it and in sRGB elsewhere, fixing the black rectangles and incorrect blend colours, with a dismissible notice when wide gamut is unavailable.
- Classify MCP `open_file` and `close_file` operations as read-only hints, and close opened document tabs through the new `close_file` tool with the usual unsaved-change prompt.
- Let the desktop app use an MCP server you started yourself by allowing the app's own origin by default, instead of requiring `OPENPENCIL_MCP_CORS_ORIGIN`.
- Explain why the local MCP server did not start — a missing `@open-pencil/mcp` install, a denied command, an early exit, or an unreachable address — with translated guidance, and find a globally installed server when the desktop app is launched from the system shell.
- Animate the AI chat tool-call disclosure, which expanded and collapsed without motion because its animation classes were misspelled.
- Mark unsaved documents and ask whether to save before closing a tab, the desktop window, or the application, rather than relying on recovery alone.
- Defer AI provider connections and system credential reads until you send a message or use a connected feature, so opening documents and browsing chat history no longer trigger unexpected credential prompts.
- Save and recover documents whose text uses disabled numeric, fraction, or small-caps OpenType features, which previously failed to write a `.fig` file.
- Update instance text properties on the canvas while typing, with grouped undo for rapid edits.
- Point Homebrew installation instructions to the official `openpencil` cask and document separate CLI installation.
- Reach the custom model option in the model picker for providers with large model catalogs instead of requiring a search for it.

### Performance

- Reduce editor pauses while generating recovery snapshots and exporting text-heavy `.fig` documents.
- Recompute layout only for the pages an edit affects, instead of every page, when editing a component or its instances.

## 0.15.0 — 2026-09-16

### Breaking changes

- Use MCP SDK v2 server/client types for programmatic MCP integrations. Define custom tools with native Valibot `input` schemas and execution metadata instead of `params`, `ParamDef`, or `paramToZod()`.
- Replace Scene Graph `overrides` records with `instanceOverrides`, using separate `self` and `descendants` maps. Rename `figmaDerivedLayout`, `figmaDerivedTextGlyphs`, and `FigmaDerivedTextGlyph` to `derivedLayout`, `derivedTextGlyphs`, and `DerivedTextGlyph`.
- Update custom Vue SDK binding providers to implement `getBindingId()` and handle `unresolved`. Replace `setValue()` with `prepareEdit()`, returning a stable edit key, captured value, setter, and restoration callback.
- Replace Vue SDK `useDialogMessages()`, `dialogMessages`, and their catalog keys with the corresponding product-domain message composables and catalogs.
- Use Vue 3.5.41 or newer within Vue 3 for the Vue SDK, and CanvasKit 0.41.1 or newer when supplying its optional CanvasKit peer. Update custom CanvasKit integrations to use `PathBuilder` and immutable `Path` operations.

### Added

- Expose design inspection and undoable layer-property and variable edits to browser agents through experimental WebMCP in supporting browsers, with explicit Off, Inspect, and Edit access controls in Settings.
- Control custom tool exposure independently through `mcp`, `ai`, and `webmcp` exclusions. Tools are included by default, subject to execution support and user permissions.
- Bind Design JSX spacing, sizing, corners, and typography directly to numeric document variables.
- Define component properties and assign instance values in Design JSX using stable property IDs.
- Save AI conversations and attachment previews locally, switch between chats, rename or delete them, and browse saved transcripts across documents. Choose whether reasoning stays collapsed, expands while thinking, or stays expanded, with animated disclosure controls that respect reduced motion.
- Add a searchable command palette for editor and application actions.
- Search current AI provider catalogs from model pickers, with curated recommendations, recent compatible models, and offline fallbacks.
- Render triangle and line arrow stroke caps on lines and open vector paths, and choose them from the stroke cap picker.
- Expose component properties and instance-swap targets through the Figma API and automation.
- Create, select, move, duplicate, transfer, and delete canvas and frame guides directly from rulers, with undoable edits, measurements, context-menu actions, and `.fig` round-trip fidelity.
- Open to a unified home with recent and configured storage documents in grid or list layouts, and open multiple selected design files in separate tabs.
- Snap vector points, moved layers, and resized edges to nearby geometry, guides, frame and canvas bounds, and whole-pixel coordinates, with visible alignment guides and persistent snapping preferences.
- Run Pi through AI SDK HarnessAgent as a configurable desktop provider with saved model profiles, secure credentials, existing MCP design tools, and per-profile thinking and permission settings.
- Combine components into variant sets through Figma API scripts and automation.
- Add local AI usage and technical diagnostics, including token telemetry, provider/model summaries, recent failures, configurable retention, export, and clear controls (#588).
- Import, render, edit, resize, select, and export Figma text-on-path layers while preserving their curved glyph layout.
- Show temporary Figma-style distance measurements between selected and Option/Alt-hovered layers (#491).
- Edit Design JSX and HTML/CSS previews in CodeMirror, with theme-aware highlighting, Tailwind viewing, completion, diagnostics, bounded execution, and session-level undo (#130).
- Set provider-specific reasoning effort on supported AI model profiles (#454).
- Show unavailable or substituted document fonts with affected-layer selection and retry actions, and expose font fidelity through the Figma API, MCP, and `openpencil fonts [file] --json`. Choose `warn`, `strict`, or `allow` font-substitution policies for file-backed CLI raster and PDF exports with `--font-policy` (#503, #625).
- Add reusable remote MCP connections for ACP agents, with Streamable HTTP endpoints and credential-backed bearer tokens.
- Author and manage multidimensional component variants and published component libraries, including revision previews, linked-instance updates, stable library identities, offline catalogs, storage-backed catalogs, and read-only library definitions (#239).
- Recover unsaved and pathless documents locally, including after closing their tabs, with options to disable recovery and restore or discard retained snapshots (#487, #505, #574).
- Inspect selected designs with a configured Vision model and attach images to AI chat with bounded analysis and previews (#232, #471).
- Pin selected layers as explicit AI chat context, show collapsible reasoning, copy individual responses, and grow the composer with multiline prompts (#13).

### Changed

- Refresh the OpenPencil mark across the editor, documentation, browser tabs, installed web apps, and desktop icons, with small-size and dark-background adaptations.
- Explore editable component, typography, and paint comparisons in the demo, with the original examples preserved on a reference page.
- Use compact desktop Home search actions with consistent responsive layout and control sizing.
- Keep pixel-grid rounding invisible while showing alignment guides only for real geometry, objects, and canvas/layout guides.
- Embed images when copying selections into Figma, and preserve geometry, text sizing, component links, variables, modes, and shared styles when pasting within OpenPencil.
- Choose the app theme and whether animations follow the system or stay off under Appearance in General Settings, with live updates and persistent preferences.
- Simplify property panels with fill and stroke style pickers in section headers, concise effect style rows, and collapsed equal corner fields when all four share a variable. Preserve applied and missing styles and remove the redundant Dimensions heading for text layers.
- Open variable pickers below their trigger when space permits, flipping above near the viewport edge.
- Keep AI chat preferences with the model overview and edit models in a fixed-size Settings pane with explicit Save and Cancel actions.
- Match page-list density to the layer tree and add subtle, reduced-motion-aware dialog transitions.
- Fade in streaming Markdown list items and code lines without animating completed responses.
- Vertically center shaped section titles and allow renaming a section by double-clicking its canvas label.
- Load supported online fonts before revealing imported pages, preserve substituted text during editing, and shape canvas labels with Inter typography and shared Arabic/CJK font fallback.
- Complete translated app, accessibility, font, color, file, clipboard, collaboration, chat, vectorization, storage, recovery, component-library, and connection feedback across supported locales, and synchronize document language with the selected locale.
- Separate local MCP server controls, browser WebMCP access, and remote connections in Settings, with inline searchable tool permissions.
- Show translated field errors, hints, and consistent contextual alerts in Settings forms, focus the first invalid field on submission, and explain missing requirements instead of silently disabling Save or Test.
- Pan horizontally with Shift+wheel while preserving native horizontal trackpad movement.

### Fixed

- Render four-point diamond gradients, preserve text layout across fill types, and keep image colors accurate on sRGB displays.
- Keep newly created and edited objects visible during zoom instead of replaying outdated scene content.
- Keep property fields and paint previews live during editing, rotated selection labels readable and aligned, and object edges stable when previews settle.
- Show compact bordered section labels with inset nested titles and clearer hover feedback.
- Keep Undo and Redo commands available as edit history changes, without requiring another scene edit.
- Avoid recursive desktop HTTP proxy requests when font downloads intercept Tauri IPC traffic.
- Keep FIT image fills proportional, centered, and fully visible without stretching or cropped edges.
- Preserve edited instance text, including cleared labels, when saving and reopening `.fig` files.
- Honor `.pen` frame layout defaults and sizing and padding shorthands so imported auto-layout frames keep their computed dimensions and child positions (#564).
- Avoid macOS Keychain prompts during credential status checks and pause repeated credential access after failures until explicitly retried from Settings.
- Honor explicit Design JSX instance dimensions and preserve authored overrides through component synchronization.
- Route browser Command/Ctrl plus and minus shortcuts to canvas zoom instead of page zoom.
- Resolve `$name` references in imported `.pen` fills, stroke fills, font families, dimensions, and spacing without requiring a `--` prefix (#563).
- Resolve bound fields in each layer’s mode, keep variable edits scoped and undoable, and make broken bindings visible and recoverable.
- Display letter spacing in pixels and support explicit automatic line height.
- Prevent the stock photo tool from replacing text, lines, structural layers, or containers with content while supporting closed shape geometry.
- Preserve imported Figma text alignment metadata, explicit normal blend modes on text and vectors, and implicit fixed text sizing in auto-layout frames across save and reload.
- Render imported Figma strokes with odd-length dash patterns correctly.
- Stop showing a misleading desktop-only warning when web font loading or catalog lookup fails.
- Resolve fallback fonts reliably for cached characters, mixed-language text, and text-case transformations.
- Preserve imported Figma divider-line geometry during auto-layout recomputation, preventing half-pixel shifts on save and reload.
- Resolve package imports under Node and Bun from ordinary tarballs while preserving Bun source-first workspace execution (#663).
- Use the user's home directory as the default MCP file root on Windows, avoiding the caller's unreliable working directory.
- Open legacy raw `.fig` files that store the Kiwi document and thumbnail without a ZIP wrapper (#582).
- Preserve a frame's auto-layout HUG sizing, variable bindings, and variable modes when converting it into a component through the Figma API or automation (#595).
- Run `openpencil import` on Node so npm-installed CLI users no longer encounter `Bun is not defined` (#575).
- Generate recent-file previews from the conventional `Cover` page without modifying the source file.
- Resolve Vue SDK semantic test selectors correctly in non-browser runtimes (#397).
- Commit vector vertex and Bézier-handle edits when the pointer is released and keep transformed vector-edit overlays aligned (#586).
- Preserve app-created component properties and instance-swap targets across `.fig` save and reload cycles (#548).
- Reconnect desktop automation to an already-running MCP server through its discovery file (#546).
- Keep text-editing carets, hit testing, and selection highlights aligned with vertically centered or bottom-aligned text (#539).
- Match AI chat code-block colors and backgrounds to the active theme, and let desktop users select and copy chat text without replacing it with canvas layers (#537, #538).
- Restore visible above, below, and child drop feedback while dragging layers in the Layers panel.
- Place editor-created instances beside nested source components in world space, including transformed parents.
- Prevent malformed collaboration updates from corrupting synchronized nodes or derived text rendering.
- Transfer native `.fig` exports over binary Tauri IPC, preventing large desktop saves from being truncated or exhausting WebView memory (#484).
- Decode zstd-compressed FIG containers and reject invalid compressed payloads (#397).
- Compose caller CSS with Tailwind defaults when importing DOM/CSS documents (#397).
- Preserve desktop HTTP timeout, abort, and empty-response semantics (#397).
- Report whether missing Figma clipboard images were actually fetched (#397).
- Report exhausted provider credit, request failures, and output-token limits through localized chat toasts and copied diagnostics (#451, #454).
- Prevent Windows desktop crashes when loading large system fonts for non-Latin text.
- Preserve open vector segments when the same vector network also contains filled regions (#450).
- Match Figma Plugin API behavior for `rescale()`, page `backgrounds`, and nullable visual `absoluteRenderBounds` (#442).
- Keep imported and pasted Figma instances linked to their remapped source components so later component edits update existing instances (#385).
- Restore native copy, cut, and paste shortcuts in desktop text inputs while preserving design clipboard handling on the canvas.
- Preserve committed desktop text input when the WebView supplies text through the input event before updating the hidden text field (#607).
- Preserve selected layers when browser clipboard serialization fails during cut operations, and fall back to the session clipboard when system clipboard access is unavailable (#568).
- Treat MCP tool results with an omitted `isError` field as successful while preserving explicit MCP errors (#583).
- Preserve effective nested instance text overrides when importing complex Figma component hierarchies (#102).
- Preserve SVG clip paths, including clip shapes referenced through `<use>`, when importing editable vectors.
- Preserve circles, ellipses, rectangles, lines, polylines, and polygons supplied as JSX children of inline SVG elements (#452).
- Stop local MCP servers after the app disconnects instead of leaving orphaned background processes (#494).
- Prevent unbounded instance duplication when editing Figma-imported or pasted components with serialized or renamed children, keep extra instance children in their intended order, and avoid pasted instances re-linking pre-existing instances during clipboard import.

### Performance

- Reduce pauses after repeated frame creation without leaving hidden property edits or popups active.
- Reduce repeated text shaping and scene invalidation while moving and resizing objects, and reuse fitting canvas labels during zoom.
- Reduce unnecessary layout work after automation and Figma API edits by updating only affected layers and containers.
- Keep rapid trackpad zoom reversals and effect-heavy document navigation responsive by cancelling obsolete reconstruction and reusing safe raster snapshots.
- Show the FIG page list from a lightweight Kiwi scan before materializing the full document.
- Avoid redundant collaboration writes when synchronized node fields have not changed.
- Release completed streaming-response state to reduce retained chat memory (#544).
- Open large documents faster by reducing repeated position calculations when finding layers under the pointer (#527).
- Avoid redundant autosaves while a `.fig` export is in progress, while ensuring newer edits are saved afterward (#528).
- Defer JSX generation and syntax highlighting until the Code panel is active, keeping large canvas selections responsive (#500).
- Paste large, flat Figma selections faster by avoiding repeated scans of clipboard layers (#500).
- Reduce peak memory during `.fig` export by sharing immutable binary resources with the isolated export graph.

### Security

- Protect new real-time collaboration sessions with stronger invitation credentials.

## 0.14.0 — 2026-08-10

### Breaking changes

- **Core SDK:** Import scene graph types, geometry, coordinate, matrix, snapping, undo, and path helpers from `@open-pencil/scene-graph`; import `.pen` parsing from `@open-pencil/pen`; import synchronous Kiwi decompression from `@open-pencil/kiwi` instead of the `@open-pencil/core` compatibility barrel; use uppercase acronym casing in exported identifiers, including `JSONObject`, `JSONArray`, `JSONValue`, `RPCCommand`, and `executeRPCCommand`; and use the renamed tool exports `importSVG`, `exportSVG`, `exportPDF`, `getJSX`, `diffJSX`, and `setPexelsAPIKey`.
- **Vue SDK:** Replace the removed color-picker model helpers with `useColorModel()`; replace the deprecated `FillPickerRoot` and `useFillPicker()` APIs with `FillRoot`, `FillSwatch`, `useFill()`, and a consumer-owned popover; rename `FontPickerUi` to `FontPickerUI`; and remove the exported `testId` prop helper types in favor of semantic component anatomy.
- **CLI and MCP SDKs:** Use uppercase acronym casing in exported identifiers, including `AppTargetCLIArgs`, `appTargetRPCArgs`, `loadRPCData`, `prepareDocumentForRPC`, `RPCSender`, `createBrowserRPCBridge`, `createMCPSessionManager`, and `createStdioRPCBridge`.

### Added

- Export selections, pages, and documents as editable PowerPoint (`.pptx`) files from the File menu, CLI, and SDK. Text, rectangles, ellipses, and lines remain editable; visually complex layers are embedded as images.
- Import HTML, CSS, Tailwind, and JSX as editable documents from the app, CLI, and SDK, and export standalone browser-ready HTML with compiled CSS and optional external assets.
- Drag image files into the desktop app and paste Figma layers with their remote image fills.
- Import dropped SVG files as editable vector layers, preserving compatible multi-color fills and transparent paints. (#386, #392, #394, #446).
- Convert image layers into editable vectors with Recraft or fal.ai from the canvas context menu. (#322).
- Browse document components as thumbnails or a list in the Assets panel, group them by page, and drag instances directly onto the canvas. (#424).
- Create centered frames from Figma-style device and asset presets, or resize selected frames to a preset while preserving their names. (#418).
- Manage pages by renaming, deleting, and dragging to reorder them in the Pages panel.
- Create text by dragging a fixed-size text box or clicking for auto-width text.
- Create and edit layout grids for frames and components, including columns, rows, counts, gutters, margins, visibility, and grid size.
- Inspect and edit constraints, stroke caps and joins, corner smoothing, shared styles, component properties, blend modes, masks, advanced typography, text resizing, and per-node export settings from the Design panel.
- Edit solid fill colors by entering hex values directly in the Design panel.
- Use Figma-style number-key opacity shortcuts: `1`–`9` set 10%–90%, `0` sets 100%, and two-digit sequences set exact values.
- Access more common design actions from the browser and desktop menus, including visibility, locking, masks, flipping, components, z-order, distribution, selection, rulers, multiplayer cursors, and Settings.
- Find overlapping layers and overflowing children from the CLI, AI tools, and MCP.
- Target a specific open document and page from live CLI and MCP automation, including sessions with multiple documents.
- Connect local MCP clients through automatically discovered private Unix sockets on macOS and Linux, with localhost TCP fallback. (#338).
- Test OpenAI-compatible provider connections from AI settings with clearer setup errors.
- Configure separate Design, Review, Fast, and Vision models, providers, endpoints, and credentials from AI settings.
- Manage AI, agent, media, and storage credentials from unified Settings, using the system credential store on desktop and encrypted browser storage by default, with a session-only browser option.
- Connect an S3-compatible storage workspace with local-first saves, background synchronization, embedded `.fig` previews loaded without downloading full documents, and automatic refresh while the workspace is active.
- Add Japanese localization and improve menu translations across the existing supported languages. (#367).
- Author richer Design JSX with components, instances, variables, gradients, structured fills, shadows, blur effects, masks, and inline SVG vectors.
- Build custom property panels and document workspaces with new Vue SDK number fields, bindable values, property sections, responsive grids, segmented controls, property lists, color models, fill controls, gradient primitives, and the headless `useDocumentWorkspace()` composable.
- Use `useColorModel()` in the Vue SDK for extensible color formats and shared RGB, HSL, HSB, and OkHCL channel behavior.
- Add dedicated SceneGraph, Pen, Kiwi, Fig, and DOM/CSS packages with documented public entry points for building on OpenPencil.

### Changed

- Simplify AI model setup with clearly separated model, connection, and advanced settings, automatic compatibility and output-limit defaults for recognized models, and an explicit custom-model option.
- Redesign the editor chrome and Design panel with denser, better-aligned controls, clearer selection and section states, improved menus and overlays, consistent light/dark theming, and better keyboard and screen-reader support.
- Choose Freeform, vertical, horizontal, or grid flow directly from the contextual Layout section, with sizing controls grouped alongside it.
- Choose Auto width, Auto height, or Fixed size directly from the Layout section for text layers.
- Scale the Layers panel to documents with thousands of nodes through virtualized rows, faster incremental updates, stable expansion, range selection, and scroll-to-selection.
- Open and save large `.fig` documents substantially faster while preserving original metadata and user edits, and switch between large pages with fewer Layers panel stalls. (#420).
- Resolve fonts before text appears, with language-aware CJK and Arabic fallbacks, character-specific remote subsets, and more reliable rendering as fonts load.
- Use MiniMax M3 as the default model for MiniMax AI connections. (#431).
- Center empty and setup states consistently across panels, dialogs, and workspaces.

### Fixed

- Keep desktop startup clean when optional MCP automation is unavailable, retain startup diagnostics for MCP-dependent features, and load JSX syntax highlighting without browser globals.

- Preserve Figma’s imported glyph outlines through layout and appearance updates so text keeps its intended weight and shape.
- Keep swapped image avatars and thin stepper dividers at their effective imported size and position.
- Scale proportion-constrained `.fig` instance geometry through fixed wrapper layers so imported logos and icons retain their intended size.
- Match Figma auto-layout spacing, padding, min/max constraints, scalar variable bindings, CanvasKit-shaped generated text, imported text bounds, and nested instance geometry more closely.
- Match Figma Plugin API vector path and network editing, including bounds, transforms, winding rules, region fills, validation, and handle mirroring. (#444).
- Let AI and MCP tools create arbitrary vectors from SVG path data, validating input without leaving blank layers behind. (#440).
- Improve AI design accuracy by exposing every supported shape, including visible stroke colors and weights in visual descriptions, and accepting supported inline SVG attributes without false warnings. (#445, #447, #448).
- Restore Anthropic AI connections in the web app instead of failing with a browser endpoint error. (#438).
- Reconnect live CLI and automation sessions automatically after an unexpected bridge disconnection.
- Keep MCP file access inside its configured root when paths contain symlinks, and strengthen local authentication token checks. (#338).
- Start globally installed ACP agents correctly on Windows instead of reporting them as unavailable. (#361).
- Resume pending cloud saves after restarting the app or temporarily losing credentials, without reviving deleted documents or overwriting newer local changes.
- Handle S3 object listings, pagination, and escaped names more reliably, and explain required CORS setup without modifying bucket rules.
- Show HTML, CSS, Tailwind, and JSX import errors instead of failing silently.
- Preserve inline SVG attributes, nested transforms, and explicit icon dimensions when rendering Design JSX artwork.
- Save auto-layout frames that stretch their children to `.fig` without failing. (#427).
- Preserve nested instance text, visibility, paint, geometry, clipping, variable modes, and component swaps in `.fig` files.
- Improve `.fig` import and rendering fidelity for groups, booleans, instances, rotated vectors, complex text fills, auto-sized text, layout grids, page guides, patterns, noise effects, masks, and canvas backgrounds.
- Preserve pages, components, prototype and library metadata, export settings, unsupported effects, and other unrelated Figma data when editing and resaving `.fig` files.
- Prevent duplicate generated IDs from corrupting `.fig` round trips.
- Preserve the whole document when exporting FIG unless a page is explicitly requested, populate unopened pages for file-mode CLI inspection, and expose vector paths and variable modes to Plugin API scripts.
- Report corrupted compressed `.fig` data as an error instead of opening it as valid content.
- Match Figma auto-layout reflow after deleting children, hiding optional instance slots, or syncing component changes.
- Make group and boolean-operation children scale with their parent during resize.
- Edit vectors in opened documents at the correct position, with live fill updates and working undo and redo. (#390).
- Keep duplicated layers independent instead of sharing mutable fills, strokes, bindings, overrides, or vector data, and remove stale bindings when paints are deleted.
- Keep desktop text visible across scene and overlay canvases, refresh it after local fonts load, and preserve rendering when an italic face is unavailable. (#395).
- Vertically center text correctly when an explicit line height adds space above and below its glyphs. (#422).
- Preserve Hangul IME composition while editing text.
- Restore desktop copy, cut, and paste when browser clipboard events are unavailable.
- Finish pasting Figma layers promptly even when remote images are slow or unavailable, and hydrate their image fills when downloads complete.
- Reuse the existing tab when reopening a file through its desktop path or browser file handle, avoiding duplicate watchers and conflicting saves. (#297).
- Share public app links from the desktop collaboration panel and send the current document to newly joined collaborators.
- Show only the most specific tooltip when property controls contain nested actions.
- Match regional browser languages to supported locales without selecting a lower-priority language. (#417).
- Improve Simplified Chinese translations and correct localized menu terminology.
- Resolve published package types correctly for TypeScript consumers and keep file-backed CLI commands working under Node.

### Security

- Update the collaboration WebSocket dependency to address a protocol-length advisory.

## 0.13.2 — 2026-05-30

### Changed

- Update the Homebrew install command to use the published `openpencil` cask.

### Fixed

- Fix the published MCP package so global installs include the `openpencil-mcp` and `openpencil-mcp-http` launchers required by desktop app integrations.

## 0.13.1 — 2026-05-29

### Fixed

- Fix the npm package contents for the CLI so Bun installs include the built `openpencil` binary and runtime bundle.

## 0.13.0 — 2026-05-29

### Fixed

- Fix the published CLI package so Bun global installs run the built `openpencil` binary instead of raw TypeScript sources.

- Greatly improve importing Figma `.fig` files with complex component systems: badges, avatars, icons, links, input fields, lists, date pickers, nested instances, component swaps, and variant properties now open much closer to their original Figma appearance.
- Fix missing or white content in imported `.fig` files caused by unresolved Figma variable bindings, including image/avatar badges, icon colors, text colors, and variable-backed component overrides.
- Preserve more Figma document details when opening and saving `.fig` files, including internal component pages, component ordering, page metadata, canvas backgrounds, text layout, glyph rendering, vector geometry, effects, shadows, and instance overrides.
- Keep user edits after opening an imported `.fig` file: changing size, position, fills, text, or layout now wins over preserved Figma round-trip data when the document is saved again.
- Fix `.fig` exports so files reopened in Figma or OpenPencil keep their pages, components, instances, text wrapping, icons, avatars, and preview thumbnail intact.
- Fix live canvas updates during move/resize/edit previews so visible scene changes repaint immediately.
- Fix accidental duplicate creation when Alt-clicking without dragging.
- Fix MCP startup in the browser.
- Fix CanvasKit loading outside the browser when project paths contain spaces.
- Render imported Figma layer and fill blend modes such as multiply, screen, overlay, difference, hue, saturation, color, and luminosity.
- Render common imported Figma mask stacks so visible layers above alpha, vector, or luminance masks are clipped by the mask shape, including consecutive mask layers.
- Render Figma-style smoothed rectangle corners, including independent corner radii, and effect blend modes from imported Figma files.
- Improve imported tiled image fills by applying Figma image transforms when repeating image patterns.
- Keep imported Figma boolean operations editable as boolean-operation nodes instead of flattening them to vectors.
- Apply imported variable font axes from Figma `fontVariations` when rendering text.
- Render more imported Figma visual metadata, including text decoration styles, leading trim, pattern fills, layout grids, page guides, and deterministic fallbacks for raw noise effects.

### Performance

- Open large `.fig` files faster by deferring work for pages you have not viewed yet while still preparing all needed content before export.
- Improve canvas responsiveness during zooming, panning, dragging, and editing by reusing cached scene backing where safe.
- Speed up `.fig` export for documents with many preserved Figma paint and variable payloads.

## 0.12.2 — 2026-05-19

### Added

- Allow OpenRouter users to enter any model ID from provider settings with cached autocomplete suggestions for tool-capable models, while keeping the curated dropdown as the default when no custom model is set.

### Changed

- Use localized app tooltips instead of native browser titles across editor controls, panels, and menus.
- Update Claude Code MCP setup documentation and the docs landing screenshot.
- Ignore non-source Markdown files in the app dev watcher so documentation edits do not reload the running editor.

### Fixed

- Route Claude Code stdio MCP requests through the live OpenPencil app connection, including immediate disconnected errors when no document is connected.
- Keep MCP disconnected guidance focused on starting OpenPencil and opening a document.
- Improve agent-rendered JSX compatibility with Figma-style text, alignment, and rotation aliases; strip HTML comments; and report unsupported props from render tools.
- Load exact text font styles after MCP and AI tool mutations so newly created bold/weighted text renders immediately.
- Include text style fields in MCP `get_node` output so agents can verify generated text accurately.
- Keep provider settings tooltip/popover composition working in WebKit.

## 0.12.1 — 2026-05-19

### Fixed

- Fix `.fig` round-trips for OpenPencil component sets and variable bindings, and recompute imported layouts after opening documents.
- Report desktop/MCP package version mismatches explicitly and include package-manager-aware install guidance from the MCP server.
- Support scoped MCP `save_file({ path })` workflows while keeping file saving in the desktop app.
- Use native Tauri path handling for save parent directories so Unicode and Windows paths are handled correctly.
- Fix the web font picker so Google Fonts remain available in Safari, local font access is requested on first open when supported, font sources are labeled, and Google font previews load lazily for visible rows.
- Fix background blur rendering so it blurs the backdrop behind a layer instead of applying a no-op content filter, and keep effect parameter controls visible in the properties panel.

## 0.12.0 — 2026-05-18

### Added

- Assets panel — browse, search, and insert document components directly from the left sidebar.
- Component variants — switch instance variants from the right inspector; default variant respects property definitions.
- Figma library metadata — component keys, source libraries, version IDs, descriptions, and docs links are preserved on import/export.
- Desktop file associations — double-click `.fig` or `.pen` files in Finder/Explorer to open them in OpenPencil.
- Auto-update — startup update checks and a Check for Updates menu item on desktop.
- Light theme with theme-aware canvas rulers.
- PDF export — available in the export panel, CLI (`--format pdf`), and MCP.
- SVG import tool for automation workflows.
- DeepSeek AI provider.
- Variable modes — create, rename, duplicate, delete, and set defaults per collection.
- Variable binding controls for fills, strokes, sizing, min/max, and typography fields.
- Auto-layout inspector controls for min/max dimensions, auto gap, wrap gap, and two-axis padding.
- Stroke dash/gap controls.
- Font settings — local font access, fallback predownloads, and downloaded font cache management.
- Editor commands for frame selection, paste to replace, Boolean operations, flatten, outline text, and outline stroke.
- Boolean operations panel control and canvas context-menu entries for flattening and outlining supported selections.

### Changed

- Smaller domain modules across core, app, Vue SDK, CLI, MCP, docs, and desktop with enforced package boundaries.
- Separate scene and overlay canvas layers — rulers, labels, and selections no longer cause scene redraws.
- Shared menu schema between browser and native Tauri menus.
- Editor command metadata now drives shortcut display across browser menus, native menus, tooltips, and context menus.
- Text-to-vector conversion now uses shared loaded-font outline geometry across Boolean, flatten, and outline commands.

### Fixed

- Fix `.fig` export of component variant properties and text stretch alignment so designs round-trip correctly through Figma.
- Fix CJK and Arabic text rendering — fallback fonts now load before the first paint instead of showing blank text.
- Fix large `.fig` files freezing on open — parsing runs in a worker, and the viewport fits to content after loading.
- Improve Figma import fidelity — variable aliases, nested instances, avatar swaps, badge internals, and input text alignment are preserved.
- Improve Figma export fidelity — flipped vectors, stroke geometry, visual overflow, and stroked-shape drop shadows are preserved.
- Fix variant switching so instances update their contents, not just the component reference.
- Fix text editing inside components and instances on double-click.
- Fix paste into selected containers and entered frames.
- Fix clipboard parsing to safely ignore invalid data.
- Fix undo/redo for duplicate, state restore, and modifier-key release.
- Prevent browser from intercepting app-level undo/redo shortcuts.
- Fix font loading and bundled font resolution.
- Show the startup loader until fonts load and the first render completes.
- Improve light theme polish and canvas ruler colors.
- Normalize browser zoom speed.
- Fix variable picker popovers and color binding swatches.
- Fix dashed strokes on vector nodes and gradient fills on text.
- Fix inner shadow rendering on text nodes.
- Fix imported Figma-derived underlined text rendering.
- Fix exponential `.fig` file growth on repeated save/load cycles.
- Fix opening large `.fig` files so every page populates component instances, preventing missing nested content when switching pages.
- Fix canvas size badges scaling with zoom.
- Fix layout inspector dropdown anchoring and spacing/padding icon clarity.
- Fix section drawing and color input forwarding in the property panel.
- Fix asset insertion coordinates inside entered containers.
- Fix MCP stdio handshake and eval return values.
- Fix `@open-pencil/vue` npm imports referencing an unexported core subpath.
- Fix Figma clipboard text compatibility — pasted OpenPencil text keeps editable fixed bounds, line wrapping, baselines, glyph offsets, and Figma edit-mode layout.
- Fix local font matching so requested upright and weighted faces do not fall back to italic or regular faces.
- Fix CanvasKit paragraph rendering to preserve requested text weights and slants.
- Fix nested text editing interactions — drill double-click enters nested text edit mode, and clicking another text node switches edit targets while editing.
- Fix auto-height text edit commits so text bounds and undo state stay in sync.
- Fix Boolean, flatten, and outline operations to reject unsupported image/complex-script sources safely instead of silently dropping geometry.
- Fix outline stroke enablement for stroked descendants inside groups and containers.

### Performance

- Event-driven canvas rendering — scene and overlay layers only repaint when their inputs change, replacing continuous polling.
- Shared RAF scheduler coalesces scene and overlay frames into a single animation frame per editor.
- Font-family fallback arrays and downloaded remote fonts are cached to avoid repeated work.
- WebGL draw-call instrumentation only runs while the profiler is active.
- Instance override resolution is cached and `.fig` pages load lazily for large files.
- Live drag/resize uses repaint-only previews to skip layout during interaction.

## 0.11.8 — 2026-04-23

### Fixed

- Fix MCP server not spawning on Windows — use `cmd /c` to resolve `.cmd` wrappers from npm global installs.
- Fix MCP server and automation WebSocket not connecting on Windows/Linux — inline `__TAURI_INTERNALS__` check at call time instead of using stale module-level `IS_TAURI` constant.
- Fix shell PATH not inherited by GUI app on macOS/Linux — add `fix-path-env-rs` to read shell config.

## 0.11.7 — 2026-04-22

### Added

- Add stdio transport for MCP server — `openpencil-mcp` now works as a proper stdio MCP server for Claude Code, Cursor, etc. HTTP server available as `openpencil-mcp-http`.
- Default canvas background to dark when system prefers dark color scheme.
- Add `list_available_fonts` MCP tool for font discovery.
- Copy node ID / XPath from context menu; CLI selection command.
- Arrow key nudge for selected nodes (1px, Shift+arrow for 10px).
- JSX renderer: `position="absolute"`, `top`, `left` props for absolute children inside auto-layout containers.
- MCP server sends `notifications/tools/list_changed` when the desktop app connects or disconnects.
- Headless text measurement via opentype.js per-glyph advance widths — no CanvasKit needed.
- Add `open_file` and `new_document` MCP tools with `OPENPENCIL_MCP_ROOT` path scoping.
- Optional `path` param on `export_image`, `export_svg`, `get_jsx` — write output to disk instead of returning base64/string.
- Multi-root JSX support — multiple top-level elements auto-wrapped in a fragment.
- `Component` and `Instance` tag aliases in JSX renderer.
- JSX prop reference doc — copy to clipboard via book icon in Code panel.
- Prompts (`CODEGEN_PROMPT`, `JSX_REFERENCE`) moved from embedded strings to markdown files.

### Fixed

- Fix Backspace not deleting selected nodes after clicking on canvas — canvas now receives focus on click so keyboard shortcuts aren't blocked by stale input focus.
- Support Cmd/Ctrl+click for additive multi-select in layers panel (previously only Shift+click worked).
- Fix macOS Tauri build — move `NSAllowsLocalNetworking` ATS config from invalid `tauri.conf.json` property to a proper `Info.plist` file.
- Fix tab order and keyboard handling in inspector panel.
- Fix design token variables not resolved before passing to yoga-layout.
- Suppress keyboard shortcuts while editing property panel inputs.
- Fix tooltip competing with popover trigger on Windows.
- Fix hit area for nodes with rotated parents.
- Error toasts auto-dismiss, deduplicate, and cap stack at 5.
- Bump yoga-layout to 3.3.0-grid.3 with `Node.free()` support.
- Bump PWA precache limit for canvaskit-webgpu.
- Fix color picker dragging flooding the undo stack — fill/stroke/effect color and opacity drags now collapse into a single undo entry per interaction via debounced batching in `PropertyListRoot`.
- Fix .fig import crash on alias variables without a GUID.
- Fix `save_file` crash on vectors with missing tangent control points — default to straight segments.
- Validate `create_vector` path JSON upfront with clear error messages for malformed input.
- Fix MCP/AI tools rejecting string-encoded numeric arguments from MCP clients (`"42"` → `42`).
- Fix "Create Instance" context menu item always grayed out — inverted disabled flag.
- Show "Create Instance" instead of "Create Component" in context menu when a component is selected.
- Fix headless layout: use stored .fig dimensions instead of rough text size estimates (26K → 11K mismatches on material3.fig).
- Fix `--help` output with huge vertical gaps between commands — remove inline examples from query description.
- Fix `openpencil-mcp` npm package missing `dist/stdio.js` — explicitly list entry points in tsconfig.
- Show toast when MCP server fails to start instead of silently swallowing the error.
- Fix provider settings popover not appearing — tooltip wrapper broke floating-ui positioning.
- Fix `set_font_range` producing invalid style runs that crash `.fig` export — use `applyStyleToRange`, apply color and fontWeight from style name.
- Fix MCP "app not connected" error — message now instructs the agent to stop and inform the user.
- Fix external links in AI panel blocked by Tauri ACL — use opener plugin instead of shell.

## 0.11.6 — 2026-04-08

### Fixed

- Switch `@open-pencil/core` build from `tsgo` + `fix-esm-import-path` to `tsdown` — fixes bare directory imports that broke Node.js and Bun consumers.

## 0.11.5 — 2026-04-08

### Fixed

- Fix published npm packages resolving to TypeScript source instead of compiled JavaScript — `publishConfig.exports` overrides are now applied during CI publish.
- Fix Windows CI build failures caused by backslash file paths in custom lint rules.

## 0.11.4 — 2026-04-08

### Fixed

- Fix `@open-pencil/core` published package containing stale import paths from before the domain module restructuring — CLI and MCP installs from npm now resolve correctly.
- Add `save_file` MCP tool for saving the current document to disk.
- Clipboard text export now writes richer v4 `derivedTextData` payloads with glyph outlines for better paste fidelity.

## 0.11.3 — 2026-04-08

### Fixed

- Show actionable install errors in the chat panel when a required local AI CLI is missing.
- Fix inline layer rename so clearing the name restores the default name, and Backspace/Delete inside rename inputs no longer delete the layer.
- Fix rotated frame hit testing, hover highlights, and selection overlays so interactive areas and overlay labels stay aligned during rotation.
- Fix text edit undo so it restores both the original text and `styleRuns`.
- Pressing Enter with a selected text node now starts text editing and selects all text.
- Fix `ScrubInput` Enter handling so committing a value no longer triggers a second blur-based commit that overwrites it.
- Show the auto-layout panel for `COMPONENT`, `COMPONENT_SET`, and `INSTANCE` nodes.
- Fix missing layout direction icons in the auto-layout controls.
- Fix nested text selection inside gradient cards.
- Unify the size control into a single inline sizing input/dropdown with shorter localized labels to prevent overflow.

## 0.11.2 — 2026-03-30

### Fixed

- Stabilize npm publishing with isolated temp publish directories instead of mutating tracked package manifests in CI.
- Strip build-time scripts and dev dependencies from generated publish manifests so tarballs pack from verified artifacts only.
- Fix `@open-pencil/mcp` release packaging so the published npm tarball includes its built `dist/` CLI and server entrypoints deterministically.
- Fix `@open-pencil/core` release build configuration so CI publish jobs include Node and Bun ambient types when compiling package artifacts.

## 0.11.1 — 2026-03-30

### Fixed

- Fix npm publishing pipeline to publish packed tarballs instead of raw package folders.
- Attempt to fix `@open-pencil/mcp` npm package contents so the published CLI includes its built `dist/` entrypoints.
- Fix `@open-pencil/vue` npm package metadata and build output so the published package resolves from `dist/` while local workspace development keeps using source aliases.

## 0.11.0 — 2026-03-30

### Added

- Lock and visibility toggle buttons in layers panel (hover to reveal, always shown when active).
- Figma-style selection scope — double-click to enter groups/frames/components, Escape to exit.
- Nested container navigation — each double-click goes one level deeper.
- Dashed border around entered container for visual feedback.
- Layer panel click syncs canvas scope automatically.
- Vue SDK internationalization primitives — `useI18n()`, locale detection, persisted locale selection, lazy-loaded locale JSON files, and exported locale metadata for custom editor shells.
- Vue SDK docs and public API audit — documented advanced exports (`useOkHCL()`, variables helpers, viewport and locale APIs), aligned docs with the actual `provideEditor()` injection model, and expanded release-ready SDK guidance.
- npm release pipeline now publishes `@open-pencil/core`, `@open-pencil/cli`, `@open-pencil/mcp`, and `@open-pencil/vue` together on version tags.
- App language picker in the menu bar — switch UI locale without reloading.
- Added a vector curve editor and improved drawing experience with the pen tool.
- Resume pen drawing from existing open path endpoints — click an endpoint to continue the curve.
- Close open paths by dragging one endpoint to the other.
- Align selected anchor points relative to each other in vector edit mode — the standard alignment buttons in the position panel now operate on selected vertices when 2 or more are selected.
- Unified core IO format registry — `.fig` is now modeled as the native document format alongside shared export adapters for PNG, JPG, WEBP, SVG, and JSX.
- Export selection or current page as `.fig` from the app export UI and app menu.
- New CLI commands: `open-pencil convert` for document conversion, `open-pencil formats` to inspect readable/writable/exportable formats, and `open-pencil lint` for design consistency, structure, and accessibility checks.
- CLI export now supports `.fig` output and routes PNG/JPG/WEBP/SVG/JSX/`.fig` through the shared IO layer.
- `Open…` now supports `.pen` Pencil documents through the shared document reader pipeline while keeping `.fig` as the native save format.
- Display‑P3 document color space pipeline — documents now default to Display‑P3, `.fig` import/export preserves document color profiles, the live canvas requests P3 surfaces with sRGB fallback, and raster/SVG export paths accept explicit color-space targets.
- Color picker overhaul — unified `RGB` / `HSL` / `HSB` / `OkHCL` field formats, slider-space-aware track/thumb previews, and better neutral-color editing behavior for fills, strokes, gradient stops, and component fills.
- OkHCL metadata now round-trips through `.fig` plugin data and integrates directly into the main fill/stroke color workflow with preview gamut diagnostics.
- Vue SDK now exposes reusable color-picker model helpers and solid fill/stroke commit helpers for custom editor shells.
- Update built-in Z.ai and MiniMax model lists — Z.ai now uses the Anthropic-compatible endpoint for GLM coding models, adds GLM-5.1, and MiniMax adds M2.7 / M2.7-highspeed.
- Arabic and RTL support across text rendering, editing, layout, export, and AI tooling — text nodes support `Auto`/`LTR`/`RTL`, auto-layout frames support `Auto`/`LTR`/`RTL` flow, and JSX/AI prompts/tools can now generate and edit both explicitly.

### Fixed

- Fix shortcuts, now work on non-English keyboard layouts.
- Fix imported `.fig` file open and page-switch regressions — loaded documents now keep graph/store state in sync, remap imported canvas/page children correctly, and recompute imported auto-layout descendants when switching pages.
- Fix first canvas render happening before fonts load — wait for fonts before the initial draw to avoid Safari and text measurement glitches.
- Preserve `fig-kiwi` version on `.fig` roundtrip — imports keep the original header version instead of rewriting everything to a hardcoded value; new files default to version 101.
- Normalize auto-layout text export for Figma — text children inside auto-layout frames now serialize with `NONE` auto-resize to match Figma behavior and avoid overflow on reimport.
- Fix keyboard editing regressions after the refactor — canvas shortcuts no longer fire while editing text, and Delete/Backspace no longer delete nodes during text entry.
- Fix MCP page switching persistence — `switch_page` now survives across tool calls in the same session.
- Improve CJK font fallback coverage — load multiple Google Fonts for broader Han/Japanese/Korean text support.
- Normalize more visible UI strings for localized app chrome — menus, panels, variables dialog, code panel, chat setup, and editor controls now respect the selected locale instead of falling back to English in common flows.
- Fix imported text rendering in browser and headless export — preserve stored bounds until fonts are ready, restore missing font-loaded guards, use natural width for `WIDTH_AND_HEIGHT` text, and clip text to node bounds.
- Fix browser/headless rendering mismatch for imported toolbar/instance content by correcting runtime imported layout recomputation instead of diverging browser rendering behavior.
- Fix `set_layout` tool not defaulting to HUG sizing when enabling auto-layout — frames now shrink/grow to fit children instead of keeping fixed dimensions.
- Normalize font family names on `.fig` export — strip optical size suffixes (e.g. "DM Sans 9pt" → "DM Sans") so Figma recognizes the font.
- TEXT nodes now default to a solid black fill — previously exported with no fill, making text invisible when opened in Figma.
- Fix save crash when COLOR variable is missing alpha channel.
- Fix console error spam on deployed web app from automation WebSocket reconnect loop.
- Fix headless CLI font fallback — bundled Inter font now ships with `@open-pencil/core` and loads without a web server.
- Locked nodes now block move, resize, rotate, and delete on canvas.
- Locked containers block double-click enter.
- Marquee selection skips locked and hidden nodes.
- COMPONENT/INSTANCE containers are now enterable via double-click.
- Replaced the alignment and reflection icons with the correct ones.

## 0.10.0 — 2026-03-15

### Added

- ACP agent support — use Claude Code, Codex, or Gemini CLI as AI assistants in the desktop chat panel.
- Permission confirmation dialog — ACP agents request user approval for file/shell operations, MCP design tools auto-approved.
- Unified MCP server — single HTTP + WebSocket proxy replaces Vite SSR bridge.
- Stock photo integration — `stock_photo` tool fetches images from Pexels or Unsplash and applies to design nodes. Provider adapter supports custom providers.
- Skeleton-first AI workflow — 4-phase design process (plan → skeleton → content fill via `replace_id` → polish) for more reliable AI-generated layouts.
- Batched AI tools — `calc` accepts arrays of expressions, `stock_photo` fetches all images in parallel, `batch_update` applies multiple property changes in one call, `describe` accepts `ids` array for multi-node inspection.
- AI visual feedback — blue pulsing border on nodes being modified, green flash on completion.
- Auto-depth `describe` — adapts inspection depth to subtree size (small block → deeper, large page → shallower).
- `set_fill` gradient support — linear gradients with `color_end` and `gradient` direction params.
- `render` tool `replace_id` — atomically swap skeleton placeholders with real content.
- MCP `export_image_file` tool for headless PNG rendering.
- Grid layout in AI chat — JSX renderer supports `grid`, `columns`, `rows`, `gap` props.
- Configurable max output tokens in AI provider settings (default 16384).
- Z.ai AI provider with GLM-5, GLM-4.7, GLM-4.6, GLM-4.5 model families.
- MiniMax AI provider with M2.5, M2.1, M2 models.

### Fixed

- Resolve variable-bound fill colors through alias chains.
- Fix SCALE constraint resizing for auto-layout instances.
- Propagate SCALE constraints through instance clone chains.
- Skip self-referencing symbolOverrides on nodes with explicit kiwi properties.
- Fix DSD resolution for swapped instance children.
- Fix instance swap override propagation through clone chains.
- Fix component property override resolution through clone chains.
- Fix text/property overrides clobbered by second transitive sync.

- Fix text rendering with wrong fonts on file open — all font weights (including default family) are now loaded before the first render.
- Fix `weightToStyle` mapping: weight 400 now correctly maps to "Regular" instead of "Medium".
- Fix detached ArrayBuffer crash when switching pages after saving — export worker now copies image buffers before transferring.
- Show warning toast when fonts fail to load, error toast when file open fails.
- Fix FillPicker crash when selecting image fills (missing `ref` import from #92).
- Fix Google Fonts TLS/network errors not cached — failed families no longer retry on every render.
- Fix CJK text garbled when font is unavailable — fallback now renders through paragraph shaper instead of raw `drawText`, preserving CJK characters via the fallback font chain.
- Fix auto-layout overflow in AI-generated designs — text wrapping, min/max constraints, absolute positioning, and FILL sizing now work correctly.
- Fix `layoutAlignSelf` limited to STRETCH — full range supported (CENTER, MAX, MIN, BASELINE).
- Fix hidden auto-layout children losing their dimensions on layout recompute.
- Fix ProviderSettings popover not visible in AI chat.
- Fix paste/copy/cut intercepted by canvas in AI chat input.
- Strip TypeScript casts from AI-generated JSX (`as any`, `as const`).
- Fix parsing complex .fig files crashing on missing GUIDs in component overrides.
- Fix headless text layout using 100×100 default size instead of estimated dimensions — multi-line wrapping now estimated correctly.
- Fix clipboard roundtrip losing properties — clipsContent, constraints, arcData, strokeCap/Join, layoutAlignSelf, textAutoResize, autoRename now preserved in Figma Kiwi serialization.
- Fix MCP headless export crashing on `window.queryLocalFonts` in non-browser runtimes (Bun/Node).
- Fix MCP `export_image` rendering blank text — fonts now loaded before rasterization.
- Fix text always using paragraph rendering with Inter fallback chain (no more missing-font garbling).
- Clip children to rounded corners when `clipsContent` is true.
- Use child shape for drop shadows on transparent containers.
- Treat `FOREGROUND_BLUR` as layer blur wrapping children.
- Fix radial, angular, and diamond gradient rendering.
- Fix .fig export roundtrip: variable GUIDs colliding with document.
- Fix file open dialog not working on first click in Safari.
- Skip variable fonts from local font access, use Google Fonts instead.
- Disable autosave by default.

### Performance

- Offload .fig parsing (unzip + Kiwi decode) to a Web Worker — main thread stays responsive during file open.
- Offload .fig compression to a Web Worker during save (was blocking 450ms+).
- Add instance index (`componentId → Set<nodeId>`) — `getInstances()` is O(1) instead of scanning all nodes.
- Defer graph event subscription until after layout computation during file open — eliminates redundant `syncInstances` calls.
- Cache label collection (sections/components) per scene mutation instead of walking the full tree every frame.
- Blocking font loading — fonts load before first render to ensure correct glyphs.

## 0.9.0 — 2026-03-09

### Added

- XPath query command — `open-pencil query design.fig "//FRAME[@width < 300]"` to find nodes by type, attributes, and tree structure using XPath selectors.
- CSS Grid layout mode — select a frame, click the grid icon in the auto layout toolbar to switch from flex to grid. Configure column/row tracks (fr, fixed px, auto), column and row gaps, and per-side padding. Powered by a [Yoga fork](https://github.com/open-pencil/yoga/tree/grid) with cherry-picked CSS Grid PRs from upstream.
- JSX and Tailwind CSS export for grid layouts — `grid grid-cols-N`, `gap-x-*`/`gap-y-*`, child `col-start-*`/`row-start-*`/`col-span-*`/`row-span-*`.
- Multi-provider AI support — connect to Anthropic, OpenAI, Google AI, or any OpenAI-compatible endpoint directly, in addition to OpenRouter. Per-provider API key storage, provider settings popover, automatic migration from single OpenRouter key.
- Anthropic-compatible provider for custom API endpoints.
- New AI tools: `get_jsx` (JSX roundtrip view), `diff_jsx` (structural diff), `describe` (semantic role, visual style, layout, design issues).
- AI visual verification — `export_image` returns image content to the model for vision-based review.
- API type toggle (Completions/Responses) for OpenAI-compatible providers.
- Figma zoom shortcuts — ⌘0 (100%), ⌘1 (zoom to fit), ⌘2 (zoom to selection), ⇧1/⇧2 alternatives.
- XPath query tool — `query_nodes` for AI/MCP with attribute selectors, tree traversal, and type filtering.

### Changed

- Padding on a frame auto-enables vertical auto-layout.
- AI tools run `computeAllLayouts` after execution — layout updates immediately.
- Enhanced AI system prompt with full JSX prop reference and verification workflow.
- Chat panel preserves messages when toggling UI visibility.
- SceneGraph event bus (nanoevents) — `node:created`, `node:updated`, `node:deleted`, `node:reparented`, `node:reordered` events replace monkey-patching in collab sync and manual render invalidation.
- Replace esbuild-wasm (14 MB) with sucrase (201 KB) for JSX transform — `buildComponent()` and `renderJSX()` now synchronous and browser-compatible.
- `useMagicKeys` keyboard shortcut system — replaces tinykeys with VueUse built-in, cross-platform Meta/Control handling, modifier exclusion for combo conflicts.
- Dev-only debug toolbar for copying chat logs.
- Auto-layout icons in layer tree — vertical (rows), horizontal (columns), and grid icons for auto-layout frames; components keep their purple diamond.
- Frame titles on canvas are now draggable — clicking a selected top-level frame's name label starts a drag.
- Compact layout controls — icon-based gap (↔/↕) and padding (T/R/B/L) inputs instead of text labels.
- Auto-detect horizontal vs vertical direction when wrapping in auto layout (Shift+A).
- Fix alignment grid for vertical layouts — visual positions now match spatial axes.
- Fix grid switch from HUG-sized frames — frame expands to fit children.
- Remove unwanted white fill when wrapping in auto layout.

### Fixed

- Serialize variables, collections, and bindings to `.fig` files — previously lost on save (#65).
- Text nodes created via MCP now render in Figma — emit `derivedTextData` with font metadata and layout size (#64).
- Double-click on layer tree no longer toggles expand/collapse — use the chevron instead.
- Page rename input matches layer rename styling.
- Fix `w="fill"`/`h="fill"` in JSX renderer — now direction-aware based on parent flex axis.
- Fix text auto-resize defaulting to fixed 100×100 — text without explicit width uses `WIDTH_AND_HEIGHT`.
- Fix `clipsContent` not propagated to Yoga — frames with clip enabled now set `Overflow.Hidden`.
- Fix `COUNTER_ALIGN_MAP` mapping stretch to `MIN` instead of `STRETCH`.
- Fix JSX export omitting x/y for absolute-positioned children.
- Fix JSX export ignoring `textAutoResize` for text sizing.
- Fix drag terminating on mouseleave — drags now continue outside the canvas.
- Fix `export_image` stack overflow on large nodes — chunked base64 encoding.
- Undo support for auto-layout reorder, layer tree reorder, and drag reparent.
- Page snapshot undo for AI tool mutations.
- Fix collab sync for same-parent reorder — `node:reordered` events now propagated to Yjs peers.
- Fix orphaned instances on clipboard paste — detach to FRAME when component is missing.
- Fix text typography lost on Figma clipboard import — preserve fontFamily, fontWeight, fontSize, lineHeight.
- Fix `copyFill` missing `gradientTransform` and `imageTransform` — gradient fills now round-trip correctly.

### Performance

- Event-driven rendering and component sync — `SceneGraph` emits typed events on mutations; `requestRender()` calls reduced from 94 to 22, component instance sync uses microtask batching with deduplication.
- Replace `structuredClone` with typed copy helpers for fills, strokes, effects, and style runs (~24× faster in hot paths).
- Filter .fig unzip to only decompress canvas and image entries, skipping metadata cruft.

## 0.8.0 — 2026-03-07

### Added

- Mobile layout & PWA — responsive editor with touch-optimized toolbar, swipeable bottom drawer (layers/properties/design/code), HUD overlay, and installable PWA with icons and service worker.
- Tailwind CSS v4 JSX export — export selections as HTML with Tailwind utility classes (`<div className="flex gap-4 p-3">`) from the Code panel, CLI (`bun open-pencil export --format jsx --style tailwind`), or programmatically via `sceneNodeToJSX(id, graph, 'tailwind')`. Supports layout, sizing, colors, border radius, opacity, rotation, overflow, shadows, blur, and typography. Uses v4 spacing semantics (px/4 multiplier) with automatic fallback to arbitrary values.
- Code panel format toggle — switch between OpenPencil (custom components) and Tailwind (HTML + utility classes) output.
- Homebrew tap — `brew install open-pencil/tap/open-pencil` for macOS (arm64 + x64), auto-updated on each release.
- Double-click to rename layers — inline rename in layer panel, shared `useInlineRename` composable.
- New AI/MCP tools: `analyze_colors`, `analyze_typography`, `analyze_spacing`, `analyze_clusters`, `diff_create`, `diff_show`, `get_components`, `get_current_page`, `arrange`, `node_to_component`.
- CLI-to-app RPC bridge — all CLI commands work against the running app when no file is specified. Start the app, then run `bun open-pencil tree` to inspect the live document.
- VitePress docs site — user guide, reference, architecture, and development docs at openpencil.dev with 6 locales (en, de, fr, es, it, pl), SEO (OG tags, hreflang, JSON-LD, sitemap), and dark theme.

### Changed

- Refactor mobile drawer tabs, layout sizing dropdowns, and inline rename to use Reka UI primitives.
- Add shared UI style helpers with tailwind-variants for menus, selects, buttons, and surfaces.
- Unified tool definitions — define once in `packages/core/src/tools/`, automatically available in AI chat, CLI, and MCP.
- Harden FigmaAPI — hide internals via Symbols, freeze arrays, fix `layoutSizing`, 30+ new properties and methods.
- Split tools into domain files (read, create, modify, structure, variables, vector, analyze) — easier to navigate and extend.
- Replace inline type definitions with named types (`Color`, `Vector`, `SceneNode`) across the codebase.
- Split 3200-line `renderer.ts` into `packages/core/src/renderer/` with 10 focused files (scene, overlays, fills, strokes, shapes, effects, rulers, labels).
- Centralize all color utilities in `packages/core/src/color.ts` — `colorToHex8`, `colorToCSSCompact`, `normalizeColor`, `colorDistance`; remove 5 duplicate implementations across the codebase.
- Add `geometry.ts` with shared rotation math (`degToRad`, `radToDeg`, `rotatePoint`, `rotatedCorners`, `rotatedBBox`).
- Extract `isArrayMixed()` helper for multi-selection property panels.

- Add `motion-v` for declarative animations — used in mobile drawer (spring-animated height with pan gestures) and toolbar (layout-animated category switching with directional slide transitions).
- Mobile drawer: replace `useSwipe` + manual rAF animation with `motion.div` `:animate` + `@pan`/`@panEnd`; always-on tab state (no more null `activeRibbonTab`); content stays rendered when closed.
- Mobile toolbar: replace manual `scrollWidth` measuring + inline CSS transitions with `motion.div layout` + `AnimatePresence` directional slide variants.
- Mobile UI cleanup: extract shared `colorToCSS` util to core, `initials` to `src/utils/text`, `toolIcons` to `src/utils/tools`; replace hand-rolled dropdowns with reka-ui Popover/DropdownMenu; narrow `mobileDrawerSnap` type to string union; move magic numbers to constants; disable PWA service worker in dev mode.
- 83 new E2E tests (57 → 140): design panel, code panel, components, copy/paste, multi-page, text editing, keyboard shortcuts, context menu.
- 150 new unit tests (588 → 738): color, undo, snap, vector, style-runs, text-editor.
- 48 new E2E tests (9 spec files) + 26 mutation unit tests + store/canvas test helpers.
- Add `data-test-id` attributes to AppearanceSection, LayoutSection, TypographySection, VariablesDialog, EditorView.

### Fixed

- Fix drawer animation jump on close — single spring transition instead of two-phase.
- Fix `ALL_TOOLS` registry missing newer tools (`analyzeColors`, `diffCreate`, `exportImage`, `arrangeNodes`).
- Fix `renderJSX` typo in tool definitions (`renderJsx` → `renderJSX`).
- Fix all oxlint warnings and tsgo errors — replace `!` non-null assertions in `use-collab.ts` with local const captures.
- Fix broken test imports — stale `../../src/engine/` paths updated to `@open-pencil/core`.
- Fix flaky E2E tests: layers panel navigates to `/demo`, zoom-to-fit test zooms in first, snapshot rendering stabilized with `workers: 1` and `colorScheme: dark`.
- Fix bogus .fig import mappings for `expanded` and `strokeMiterLimit` fields.
- Fix PWA manifest error in dev mode, handle invalid font data gracefully.
- Fix eval response unwrapping and `export_jsx` page selection in RPC bridge.
- Fix automation commands not recomputing layouts after mutations.
- Fix workspace dependency not resolved when installing from npm (switch CI to pnpm publish).

## 0.7.0 — 2026-03-05

### Added

- SVG export — export selections as SVG from the export panel, context menu, CLI (`bun open-pencil export --format svg`), or MCP/AI tools (`export_svg`). Supports rectangles, ellipses, lines, stars, polygons, vectors, text with style runs, gradients, image fills, effects, blend modes, clip paths, and nested groups (#46).
- Copy/Paste as submenu in context menu — Copy as text, Copy as SVG, Copy as PNG (⇧⌘C), Copy as JSX.
- Stroke align (Inside/Center/Outside) with clip-based rendering matching Figma behavior.
- Individual stroke weights per side (Top/Right/Bottom/Left) with side selector dropdown.
- Google Fonts fallback — automatically loads fonts from Google Fonts API when not available locally.
- Auto-save toggle in File menu — disable to prevent automatic writes to the opened .fig file.
- Renderer profiler with in-canvas HUD overlay, GPU timing, and phase instrumentation.

### Changed

- Replace custom color picker with Reka UI Color components (ColorArea, ColorSlider, ColorField) — adds keyboard navigation and accessibility to the color area, hue, and alpha controls.

### Fixed

- CJK text rendering — load a system CJK font (PingFang SC, Microsoft YaHei, Noto Sans CJK) as fallback; falls back to Noto Sans SC from Google Fonts when no system font is available (#48).
- Font registration errors no longer cache invalid font data — `loadFont` only caches after successful CanvasKit registration.
- Fix `render` tool failing on Windows + Bun with "Cannot find module" error (#43).
- Fix hover highlighting nodes from internal component pages — scope hit-test to current page.
- Fix hit-testing on transparent frames and groups — empty containers without fills or strokes are now click-through, clipping parents reject hits outside their bounds, matching Figma behavior.
- Fix instance overrides on .fig import and clipboard paste — resolve guidPaths by overrideKey, handle component swaps (`overriddenSymbolID`), propagate through nested clone chains. Import and paste now share a single override engine.
- Apply Figma component property assignments on import — boolean visibility toggles and instance swaps via `componentPropRefs`/`componentPropAssignments`.
- Apply `derivedSymbolData` sizes on import — containers now shrink correctly when component properties hide children.
- Fix override resolution for nested instance targets — check the current node before searching descendants.
- Fix component property assignments for nested instances — resolve scoped `componentPropAssignments` inside `symbolOverrides` via guidPath, handle `guidValue` for instance swaps, reorder phases so transitive sync doesn't clobber visibility.
- Pixel-perfect vector rendering using pre-computed `fillGeometry`/`strokeGeometry` blobs from .fig files — eliminates white gaps between adjacent stroked shapes.
- Stroke outlines on clipboard paste — convert vectorNetwork paths to filled outlines via CanvasKit when geometry blobs are unavailable.
- Apply `derivedSymbolData` transforms and geometry during import — instance children render at correct scale and position.
- Fix internal pages becoming visible after .fig round-trip — preserve `internalOnly` flag on export.
- Scope layout recomputation to current page for paste/undo/font-load (major speedup on large multi-page files).
- Show loading overlay until all document fonts are loaded (no more partially rendered text).
- Load fonts when switching pages (previously only loaded for the first page).
- Always show visibility toggle on fill, stroke, and effect rows (matches Figma).
- Fix renderer crash on double destroy when closing files quickly.
- Fix .fig page ordering — use deterministic byte comparison for fractional index positions.
- Fix text truncation using `textTruncation` field instead of `textAutoResize`.
- Fix horizontal scrollbar on design and pages panels.
- Style scrollbars for Tauri (thin dark overlay instead of default OS chrome).
- Enable file watcher in Tauri — `watch` feature was missing from `tauri-plugin-fs`.

## 0.6.0 — 2026-03-04

### Added

- Multi-selection properties panel — edit position, size, appearance, fill, stroke, and effects across multiple selected nodes.
- Shared values display normally, differing values show "Mixed".
- W/H inputs in multi-selection mode.
- Flip horizontal/vertical using scale transform instead of rotation.
- Single-node alignment aligns to parent frame bounds.
- ACP agent package — Agent Communication Protocol server for AI coding tools, reusing core ToolDefs.

### Changed

- Apple code signing and notarization for macOS builds.
- Git LFS storage moved from GitHub to Cloudflare R2.

### Fixed

- Fix Figma clipboard paste: extract shared kiwi→SceneNode conversion, fixing broken auto-layout, missing gradient/image fills, effects, style runs, and text properties.
- Fix vector rendering on paste — scale path coordinates from Figma's normalizedSize to actual node bounds.
- Fix pasted instances having no children — populate from component via symbolData when both are in clipboard.
- Detect component sets on import — promote FRAME nodes with VARIANT componentPropDefs to COMPONENT_SET.
- Skip internal canvas on paste — components on Figma's hidden internal page populate instances but are not pasted as visible nodes.
- Apply instance overrides on paste — text content, fills, visibility, layoutGrow, and textAutoResize from symbolOverrides.
- Fix auto-layout child ordering — sort by geometric position instead of z-order position strings.
- Load fonts on paste and .fig import — collect font families from text nodes and load into CanvasKit.
- Text measurement in auto-layout — use CanvasKit paragraph metrics for WIDTH_AND_HEIGHT text nodes.
- Recompute layouts after font loading completes.
- Fix PERCENT line height conversion — was stored as raw value instead of pixels.
- Fix InvalidCharacterError when copying nodes with non-ASCII text.
- Load all font weight/style variants needed by pasted text nodes.
- Fix font loading not registering in core cache.
- Fix halfLeading applied to text measurement — enable only for rendering.
- Clear hover on zoom/pinch to keep scene picture cache valid.
- Fix flip buttons using rotation math instead of actual mirroring.
- Fix flip transform encoding — scale first matrix column only (was incorrectly producing 180° rotation).
- Decode flip state from .fig transform matrix on import.

## 0.5.1 — 2026-03-03

### Fixed

- Fix File → Save crash when document has layer blur effects.

## 0.5.0 — 2026-03-03

### Added

- Effects rendering: drop shadow, inner shadow, shadow spread, layer blur, background blur, foreground blur.
- Text shadows render on glyphs instead of bounding box.
- Multi-file tabs — open multiple documents in tabs within a single window.
- Tab bar with close buttons, middle-click to close, and new tab (+) button.
- Keyboard shortcuts: ⌘N/⌘T new tab, ⌘W close tab, ⌘O opens in new tab.
- Native Tauri menu: File → New and File → Close Tab wired to tab actions.
- Render text from SkPicture cache when fonts are missing — pixel-perfect display without the font installed.
- Missing font indicator (⚠) next to font picker in the sidebar.
- Right-click context menu on layers panel — same actions as the canvas context menu.
- 40+ new AI/MCP tools ported from figma-use:
  - Granular set tools: `set_rotation`, `set_opacity`, `set_radius`, `set_minmax`, `set_text`, `set_font`, `set_font_range`, `set_text_resize`, `set_visible`, `set_blend`, `set_locked`, `set_stroke_align`
  - Node operations: `node_bounds`, `node_move`, `node_resize`, `node_ancestors`, `node_children`, `node_tree`, `node_bindings`, `node_replace_with`
  - Variable CRUD: `get_variable`, `find_variables`, `create_variable`, `set_variable`, `delete_variable`, `bind_variable`
  - Collection CRUD: `get_collection`, `create_collection`, `delete_collection`
  - Boolean operations: `boolean_union`, `boolean_subtract`, `boolean_intersect`, `boolean_exclude`
  - Vector path tools: `path_get`, `path_set`, `path_scale`, `path_flip`, `path_move`
  - Create tools: `create_page`, `create_vector`, `create_slice`
  - Viewport: `viewport_get`, `viewport_set`, `viewport_zoom_to_fit`, `page_bounds`
  - Misc: `flatten_nodes`, `list_fonts`
- `set_text_properties` tool: alignment, auto-resize, decoration.
- `set_layout_child` tool: sizing, grow, align_self, positioning.
- 13 MCP server integration tests via `InMemoryTransport`.

### Changed

- Resizable pages/layers split in left panel with reka-ui Splitter.
- Layers tree auto-expands and scrolls to reveal selected node.
- Loading overlay on canvas while opening .fig files.
- Hide internal-only pages (e.g. "Internal Only Canvas" in design systems).
- Render page dividers — pages named with only dashes/asterisks/spaces show as horizontal lines.
- Only show component labels for COMPONENT and COMPONENT_SET, not instances.
- Replace all native `<select>` dropdowns with reka-ui `AppSelect` component.
- Smoother trackpad pinch-to-zoom with `Math.exp` curve and deltaMode normalization.
- Fix font picker dropdown truncating long font names.
- Show explanation in font picker when Local Font Access API unavailable (Safari/Firefox).

- Auto-populate GitHub Release notes from CHANGELOG.md via `ffurrer2/extract-release-notes@v2`.
- Skip already-published npm versions on CI re-runs instead of failing.
- Exclude non-app directories from Vite file watcher.

- Extract shared color constants (`BLACK`, `TRANSPARENT`, `DEFAULT_SHADOW_COLOR`) — replaces 8 inline literals across core.
- Extract shared `NodeContextMenuContent` component to avoid menu duplication.
- Fix `@open-pencil/core` dep in MCP package: `workspace:*` for local dev (pnpm resolves at publish time).
- Replace store thunks with a late-binding proxy.

- Clipboard roundtrip tests: encode to Figma Kiwi binary → decode → verify.
- 9 visual regression snapshot tests for effects rendering.
- Zoom/pan E2E tests and pipeline benchmark.
- MCP server edge-case tests for `find_nodes` and Zod validation.
- 6 unit tests for absolute position cache.

### Fixed

- Fix drop shadow rendering on top of fills — shadow now draws behind opaque content.
- Fix effect property changes not recorded in undo/redo history.
- Fix active tab text invisible against same-color background.
- Fix clipboard "Outside int range" error — `pasteID` used unsigned int exceeding Kiwi's signed 32-bit field.
- Error toasts are now sticky (don't auto-dismiss), with selectable text, copy button, and close button.
- Truncate long node names in export button.

### Performance

- Per-node SkPicture cache for effect rendering — unchanged shadow/blur nodes replay from cache on scene redraws.
- Drop shadows use `MaskFilter` direct draw instead of `saveLayer` offscreen buffers.
- Cached `ImageFilter`, `MaskFilter`, reusable effect paint — zero per-frame WASM allocations for effects.
- Reuse GL context on panel resize — swap surface without recreating renderer, preserving all caches.
- Per-frame absolute position cache — avoids repeated parent-chain walks during rendering.
- Optimize zoom/pan smoothness with `shallowReactive`, `useRafFn`, and input coalescing.

## 0.4.2 — 2026-03-02

### Changed

- Import additional properties from Figma clipboard: `layoutAlignSelf`, `clipsContent`, `fontWeight`, `italic`, `letterSpacing`, `lineHeight`.
- Convert `letterSpacing` PERCENT units to pixels based on font size.

- 7 new clipboard import unit tests (14 total).

### Fixed

- Fix Figma clipboard paste: skip non-visual node types (variables, widgets, stickies, connectors).
- Fix text not rendering after paste — `letterSpacing` from Figma is a `{value, units}` object, was passed as-is → `NaN` broke CanvasKit paragraph layout.
- Fix undo/redo for Figma paste — no undo entry was recorded; redo duplicated `childIds`.
- Center pasted Figma content in viewport instead of using original coordinates.
- Compute auto-layouts after clipboard paste (same as .fig import and demo creation).

## 0.4.1 — 2026-03-02

### Changed

- Highlight copy & paste with Figma in README and feature docs.
- Replace "fig-kiwi" format name with "Kiwi binary" — the format is shared between .fig files and clipboard.

### Fixed

- Fix text disappearing after hover when SkPicture cache was recorded before fonts loaded.
- Invalidate scene picture cache on font load to prevent stale fallback text.

## 0.4.0 — 2026-03-02

### Added

- MCP server (`@open-pencil/mcp`) — 29 tools for headless .fig editing via stdio (Claude Code, Cursor, Windsurf) or HTTP (Hono + Streamable HTTP with sessions).
- `openpencil-mcp` and `openpencil-mcp-http` binaries — install globally via `bun add -g @open-pencil/mcp`.

### Changed

- All packages emit JS via tsgo + fix-esm-import-path — `@open-pencil/core` and `@open-pencil/mcp` work on Node.js without Bun.
- Core package exports: `bun` condition → src (dev), `import` condition → dist (npm consumers).
- `@open-pencil/mcp` added to CI publish workflow.

## 0.3.2 — 2026-03-02

### Changed

- Visual regression tests for SkPicture cache: hover on/off cycle, multiple cycles, mouse hover, scene change + hover.
- Type `window.__OPEN_PENCIL_STORE__` globally, remove ad-hoc casts from tests.

### Performance

- Re-apply SkPicture scene caching for ~7x faster pan/zoom (0.98ms vs 6.8ms per frame at 500 nodes).

## 0.3.1 — 2026-03-02

### Fixed

- Fix text disappearing after hovering a frame (revert SkPicture scene caching).
- Fix macOS startup hang: async font loading, show window on reopen.

## 0.3.0 — 2026-03-01

### Fixed

- Fix npm publish: use pnpm for workspace dependency resolution with provenance.
- CLI version now reads from package.json instead of hardcoded value.
- Update README: accurate app size (~7 MB), streamlined feature list, current project structure.

### Performance

- SkPicture scene caching — pan/zoom replays cached display list instead of re-rendering all nodes.
- Cache vector network paths — avoid rebuilding WASM paths every frame.
- Cache ruler and pen overlay paints — eliminate 10 WASM Paint allocations per frame.
- Only enable `preserveDrawingBuffer` in test mode.
- Hoist URL param parsing out of render loop.

## 0.2.1 — 2026-03-01

### Changed

- Panel header with app logo, editable document name, and sidebar toggle.
- ⌘\\ to toggle side panels for distraction-free canvas.
- Panels hidden by default on mobile (< 768px).
- Floating bar with logo, filename, and restore button when panels hidden.
- Always show local user avatar in collab header.
- Touch support for pan and pinch-zoom on iOS.

### Performance

- Stubbed shiki to remove 9MB of unused language grammars (20MB → 11MB bundle).

## 0.2.0 — 2026-03-01

### Added

- Real-time P2P collaboration via Trystero (WebRTC) + Yjs CRDT.
- Peer-to-peer sync — no server relay, zero hosting cost.
- WebRTC signaling via MQTT public brokers.
- STUN (Google, Cloudflare) + TURN (Open Relay) for NAT traversal.
- Awareness protocol: live cursors, selections, presence.
- Figma-style colored cursor arrows with name pills.
- Click peer avatar to follow their viewport, click again to stop.
- Stale cursor cleanup on peer disconnect.
- Local persistence via y-indexeddb — room survives page refresh.
- Share link at `/share/<room-id>` with vue-router.
- Secure room IDs via `crypto.getRandomValues()`.
- Removed Cloudflare Durable Object relay server (`packages/collab/`).

### Changed

- Toast notifications via Reka UI Toast — top-center blue pill for info, red for errors.
- Global error handler (window.error + unhandledrejection) shows errors as toasts.
- Link copied toast on share and copy link actions.
- HsvColorArea extracted as shared component (ColorPicker + FillPicker).
- Scrollable app menu without visible scrollbar.
- Selection broadcasting to remote peers.

## 0.1.0-alpha — 2026-03-01

First public alpha. The editor is functional but not production-ready.

### Added

- Canvas rendering via CanvasKit (Skia WASM) on WebGL surface.
- Rectangle, Ellipse, Line, Polygon, Star drawing tools.
- Pen tool with vector network model (bezier curves, open/closed paths).
- Inline text editing on canvas with phantom textarea for input/IME.
- Rich text formatting: bold, italic, underline per-character via style runs.
- Font picker with system font enumeration (font-kit on desktop, Local Font Access API in browser).
- Auto-layout via Yoga WASM (direction, gap, padding, justify, align, child sizing).
- Components, instances, component sets with live sync and override preservation.
- Variables with collections, modes, color bindings, alias chains.
- Undo/redo for all operations (inverse-command pattern).
- Snap guides with rotation-aware edge/center snapping.
- Canvas rulers with selection range badges.
- Marquee selection, multi-select, resize handles, rotation.
- Group/ungroup, z-order, visibility, lock.
- Sections with title pills and auto-adoption of overlapping nodes.
- Multi-page documents with independent viewport state.
- Hover highlight following node geometry (ellipses, rounded rects, vectors).
- Context menu with clipboard, z-order, grouping, component, and visibility actions.
- Color picker with HSV, gradients (linear, radial, angular, diamond), image fills.
- Properties panel: position, appearance, fill, stroke, effects, typography, layout, export.
- ScrubInput drag-to-change number controls.
- Resizable side panels via reka-ui Splitter.

- .fig file import via Kiwi binary codec (194 definitions, ~390 fields).
- .fig file export with Kiwi encoding, Zstd compression, thumbnail generation.
- Figma clipboard: copy/paste between OpenPencil and Figma.
- Round-trip fidelity for supported node types.

- Built-in AI chat in properties panel (⌘J).
- Direct browser → OpenRouter communication, no backend.
- Model selector: Claude, Gemini, GPT, DeepSeek, Qwen, Kimi, Llama.
- 10 AI tools: create_shape, set_fill, set_stroke, update_node, set_layout, delete_node, select_nodes, get_page_tree, get_selection, rename_node.
- Streaming markdown responses (vue-stream-markdown).
- Tool call timeline with collapsible details.

- JSX export of selected nodes with Tailwind-like shorthand props.
- Syntax highlighting via Prism.js.
- Copy to clipboard.

- `info` — document stats, node types, fonts.
- `tree` — visual node tree.
- `find` — search by name/type.
- `export` — render to PNG/JPG/WEBP at any scale.
- `node` — detailed properties by ID.
- `pages` — list pages with node counts.
- `variables` — list design variables and collections.
- `eval` — run scripts with Figma-compatible plugin API.
- `analyze colors` — color palette usage.
- `analyze typography` — font/size/weight distribution.
- `analyze spacing` — gap/padding values.
- `analyze clusters` — repeated patterns.
- All commands support `--json`.

- Scene graph with flat Map storage and parentIndex tree.
- FigmaAPI with ~65% Figma plugin API compatibility.
- JSX renderer (TreeNode builder functions with shorthand props).
- Kiwi binary codec (encode/decode).
- Vector network blob encoder/decoder.

- Tauri v2 (~5 MB).
- Native menu bar, save/open dialogs.
- System font enumeration via font-kit.
- Zstd compression in Rust.
- macOS and Windows builds via GitHub Actions.

- Runs at [app.openpencil.dev](https://app.openpencil.dev).
- No installation required.
- File System Access API for save/open (Chrome/Edge), download fallback elsewhere.

- [openpencil.dev](https://openpencil.dev) — VitePress site with user guide, reference, and development docs.
- Deployed via Cloudflare Pages.
