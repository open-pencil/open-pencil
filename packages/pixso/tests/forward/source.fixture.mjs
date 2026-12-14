import { deflateSync } from 'fflate'

import { buildFigKiwi } from '@open-pencil/kiwi/fig/container'
import { compileSchema, encodeBinarySchema, parseSchema } from '@open-pencil/kiwi/schema-runtime'

const schema = parseSchema(`
struct Guid { uint sessionID; uint localID; }
message Parent { Guid guid = 1; string position = 2; }
enum NodeType { DOCUMENT = 1; CANVAS = 2; }
message NodeChange {
  Guid guid = 1; Parent parentIndex = 2; NodeType type = 3; string name = 4;
}
message Message { NodeChange[] nodeChanges = 1; }
`)

export function sourceCanvas(kind = 'design') {
  const guid = (localID) => ({ sessionID: 0, localID })
  const payload = compileSchema(schema).encodeMessage({
    nodeChanges: [
      { guid: guid(0), type: 'DOCUMENT' },
      {
        guid: guid(1),
        type: 'CANVAS',
        name: 'Example',
        parentIndex: { guid: guid(0), position: 'a' }
      }
    ]
  })
  return buildFigKiwi(deflateSync(encodeBinarySchema(schema)), payload, undefined, undefined, kind)
}
