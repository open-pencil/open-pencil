# Sketch fixtures

`saved.sketch` is a document as Sketch itself saves it: file format 182, written by `sketchtool` from Sketch 2025.3 (build 220524). Its source is `savedSource()` in `tests/helpers/saved.ts`, written by this repository, so the file carries no third-party content. It holds a symbol with a text and a swatch-bound fill, an instance overriding both, a frame with a background, a shared layer style, a shared text style, a two-run text whose second run names the swatch, and a linear gradient.

To make it again, on a Mac with Sketch installed, from the repository root:

```sh
bun -e "import { savedSource } from './packages/sketch/tests/helpers/saved'; await Bun.write('source.sketch', savedSource())"
/Applications/Sketch.app/Contents/Resources/sketchtool/bin/sketchtool migrate source.sketch --output=packages/sketch/tests/fixtures/saved.sketch
```

`tests/saved.test.ts` checks that the reader reads the saved file as it reads its source.

`stacks.sketch` holds one frame per Sketch 2025 stack setting, built and saved by Sketch 2025.3 itself through its plugin API from `stacks.sketchscript`: rows and columns, gaps and padding, each alignment, space between and around, wrapping, filling, fitting, a layer that ignores the stack, a hidden layer that keeps its space, and a nested stack. Its layers are where Sketch's own layout put them. To make it again, with Sketch open and no window waiting in it:

```sh
bun -e "import { sketchArchive } from '@open-pencil/test-support/sketch/archive'; await Bun.write('empty.sketch', sketchArchive([]))"
SKETCHTOOL=/Applications/Sketch.app/Contents/Resources/sketchtool/bin/sketchtool
$SKETCHTOOL migrate empty.sketch --output="$PWD/base.sketch"
$SKETCHTOOL run-script "$(cat packages/sketch/tests/fixtures/stacks.sketchscript)" \
  --context="{\"base\":\"$PWD/base.sketch\",\"out\":\"$PWD/packages/sketch/tests/fixtures/stacks.sketch\"}"
```

`packages/core/tests/io/formats/sketch/stacks.test.ts` checks that auto layout puts every layer where Sketch's layout did.
