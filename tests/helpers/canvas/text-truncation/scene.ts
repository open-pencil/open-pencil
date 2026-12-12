import type { SceneGraph } from '@open-pencil/scene-graph'

/** A fixed box two lines tall whose text runs longer, so the second line ends truncated. */
export function createTruncatedLinesScene(graph: SceneGraph, pageId: string): void {
  graph.createNode('TEXT', pageId, {
    name: 'Two wrapped lines, the second truncated',
    x: 40,
    y: 40,
    width: 336,
    height: 40,
    text: 'Writing and editing texts, explaining complex topics, generating ideas, answering questions and summarising long documents into short notes',
    fontFamily: 'Inter',
    fontSize: 14,
    lineHeight: { value: 18, unit: 'PIXELS' },
    textAutoResize: 'NONE',
    textTruncation: 'ENDING'
  })
}
