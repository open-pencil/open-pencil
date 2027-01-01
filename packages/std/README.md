# @open-pencil/std

OpenPencil's own standard library, beside [es-toolkit](https://es-toolkit.dev): small helpers every OpenPencil package needs that es-toolkit doesn't have. It has no dependencies and runs in browsers, Node, Bun, and Cloudflare Workers.

| Import | What it has |
| --- | --- |
| `@open-pencil/std/timing` | Lengths of time (`SECOND_MS` to `DAY_MS`), deadline tiers (`DEADLINE_MS`), `withDeadline`, `untilAborted`, `anySignal`, `sleep`, and retry backoff (`BACKOFF`, `backoffDelay`). |
| `@open-pencil/std/random` | `randomHex`, `randomInt`, and `randomIndex`, from `crypto.getRandomValues`. |
| `@open-pencil/std/arrays` | `appendAll`, `insertAll`, `minOf`, and `maxOf`, which never spread an array into arguments, so large inputs don't overflow the stack. |
| `@open-pencil/std/json` | The `JSONValue`, `JSONObject`, `JSONArray`, and `JSONPrimitive` types. |
| `@open-pencil/std/errors` | `errorMessage`, `toError`, `hasErrorCode`, and `isAbortError`, for whatever was thrown. |
| `@open-pencil/std/records` | `isRecord` and the `UnknownRecord` type, for reading objects before validating them. |
| `@open-pencil/std/strings` | `compareCodeUnits`, an order for strings that is the same on every machine, unlike `localeCompare`, and `searchFold`, which folds case for a search that matches the same everywhere, Turkish `İ` and `ı` included. |
| `@open-pencil/std/async` | `createDeferred`; `createMutex`, whose holders take turns and stop waiting when their signal aborts; and `createKeyedMutex`, a mutex for each key that is dropped once idle. |
| `@open-pencil/std/hosts` | `isLoopbackHostname`, for a hostname that is this computer's own. |
