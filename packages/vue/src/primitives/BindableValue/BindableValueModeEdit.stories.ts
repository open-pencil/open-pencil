import preview from '#storybook/preview'

import ModeEdit from './examples/ModeEdit.vue'

// Kept apart from BindableValue.stories.ts: this example builds a real editor, and the
// docs pages render the lighter state matrix, so the engine must not share its module.
const meta = preview.meta({
  title: 'Vue SDK/Primitives/BindableValue'
})

export const ModeEditing = meta.story({
  render: () => ({ components: { ModeEdit }, template: '<ModeEdit />' })
})
