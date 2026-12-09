# @open-pencil/sprite

Aseprite `.ase`/`.aseprite` codec and SceneGraph sprite adapter.

The codec reads and writes the sprite files Aseprite and LibreSprite save, and Pixelorama imports and exports: RGBA, grayscale and indexed sprites, layers and groups, image, linked and tilemap cels, tags, palettes, slices, tilesets, color profiles and user data. Chunks it does not read are kept and written back. It is written from Aseprite's published [file format specification](https://github.com/aseprite/aseprite/blob/main/docs/ase-file-specs.md), not from Aseprite's or LibreSprite's source, whose licenses this MIT package cannot take code from.

```ts
import { readAseFile, writeAseFile } from '@open-pencil/sprite'

const file = readAseFile(bytes)
const saved = writeAseFile(file)
```

`spriteGraphFromAse` builds a pixel document from a file, and `aseFromSpriteGraph` writes it back. A sprite is a frame holding a rectangle per layer, filled with the image of the cel its frame shows; the sprite's and its layers' plugin data keep every frame (`@open-pencil/scene-graph/sprite`), and whatever the file holds beyond them, so an opened file saves as it was. A cel is kept as an 8-bit RGBA PNG, and an indexed sprite's cel also as its palette indices. It does not depend on `@open-pencil/core`, which registers the codec as the pixel document's file format.

A file that claims to unpack to more than `MAX_ASE_UNPACKED_BYTES` of pixels, or is truncated or malformed, throws a `SpriteFileError`.
