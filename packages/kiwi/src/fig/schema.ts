import { parseSchema } from '../schema-runtime'
import schemaText from './schema/fig.kiwi?raw'

export default parseSchema(schemaText)
