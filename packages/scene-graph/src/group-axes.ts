import { getNodeLocalMatrix, isTransformed, type NodePlacement } from './coordinate'
import Matrix, { type Mat3 } from './matrix'

export interface GroupAxes {
  toFrame: Mat3
  turned: boolean
}

export function groupAxes(group: NodePlacement, holder?: GroupAxes): GroupAxes {
  const matrix = getNodeLocalMatrix(group)
  return {
    toFrame: holder ? Matrix.multiply(holder.toFrame, matrix) : matrix,
    turned: isTransformed(group) || (holder?.turned ?? false)
  }
}
