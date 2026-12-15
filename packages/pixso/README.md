# @open-pencil/pixso

Read and write normalized Pixso `.pix` archives with embedded Kiwi schemas (v10.01 and v10.04). This package works on the archive and its `PixsoMsg`, not on a scene graph.

```ts
import { readPixsoArchive, writePixsoArchive } from '@open-pencil/pixso'

const archive = await readPixsoArchive(bytes)
const output = await writePixsoArchive(archive)
```

Edit `archive.message` using fields from the embedded schema. Known enum values use their names; unknown codes stay numeric. The writer uses the original document filename and preserves `schemaBytes` and the contents of `members`, including the raw `VERSION` file. Changing the parsed version alone is an error. Repacking does not preserve ZIP metadata or guarantee identical archive bytes.

Archives must have flat, unique member names, one `.pix` document with a Zstd payload, `pixso.binary` and `VERSION`.

The limits below are resource budgets for this in-memory codec, not Pixso format limits:

- The archive, unpacked entries and decoded payload are each limited to 512 MiB because multiple representations can coexist during a read or write. The payload check runs after decompression, so this is not a peak memory bound.
- The 8,192-member limit bounds per-file work and metadata even when the entries are tiny or empty.
- Kiwi limits arrays of zero-byte structs to 65,536 elements because the input size cannot bound their object count.
