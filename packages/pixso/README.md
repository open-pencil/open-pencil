# @open-pencil/pixso

Read and write normalized Pixso `.pix` archives with embedded Kiwi schemas (v10.01 and v10.04). This package works on the archive and its `PixsoMsg`, not on a scene graph.

```ts
import { readPixsoArchive, writePixsoArchive } from '@open-pencil/pixso'

const archive = await readPixsoArchive(bytes)
const output = await writePixsoArchive(archive)
```

Edit `archive.message` using fields from the embedded schema. Known enum values use their names; unknown codes stay numeric. The writer uses the original document filename and preserves `schemaBytes` and the contents of `members`, including the raw `VERSION` file. Changing the parsed version alone is an error. Repacking does not preserve ZIP metadata or guarantee identical archive bytes.

Archives must have flat, unique member names, one `.pix` document with a Zstd payload, `pixso.binary` and `VERSION`. The codec accepts up to 8,192 members and checks the archive, unpacked entries and decoded payload against a 512 MiB limit each. The payload check runs after decompression; these are not peak memory limits.
