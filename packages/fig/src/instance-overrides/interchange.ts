import { createResourceResolver } from '../document/resource-reference'
import { createOccurrenceInterpreter } from './interpret'
import { findSegment, isRootGuid, resolveOccurrencePath, SegmentError } from './occurrence/path'

/** Resolve a segment for interchange. Missing data can be reported; ambiguity is still an error. */
function findInterchangeSegment(
  ...args: Parameters<typeof findSegment>
): ReturnType<typeof findSegment> | undefined {
  try {
    return findSegment(...args)
  } catch (error) {
    if (error instanceof SegmentError && error.count === 0) return undefined
    throw error
  }
}

/** The FIG address resolution services used by format converters. */
export const figInterchange = {
  createOccurrenceInterpreter,
  createResourceResolver,
  findSegment: findInterchangeSegment,
  isRootGuid,
  resolveOccurrencePath
}
