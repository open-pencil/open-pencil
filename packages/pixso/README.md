# @open-pencil/pixso

Private workspace package for normalized Pixso `.pix` archives with embedded Kiwi schemas (v10.01 and v10.04).

```ts
import { readPixsoArchive, writePixsoArchive } from '@open-pencil/pixso'

const archive = await readPixsoArchive(bytes)
const output = await writePixsoArchive(archive)
```

Edit `archive.message` using fields from the embedded schema. Known enum codes decode to names, unknown codes to numbers. `archive.files` contains the original unzipped files, including `VERSION`, `pixso.binary` and the single `.pix` document. Writing replaces only the document in the output, not in `archive.files`. ZIP metadata and container bytes may change.

The codec keeps all ZIP members in memory and limits their combined unpacked size to 512 MiB. This is not a bound on Zstd decompression, decoded objects or peak memory. Member names are archive keys, not safe filesystem paths.
