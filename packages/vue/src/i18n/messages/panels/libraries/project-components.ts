import { count, params } from '@nanostores/i18n'

/** Messages for the components of a project's dev server, listed in the Assets panel. */
export const projectComponentsMessageDefaults = {
  selectComponent: params('Select {name}'),
  placeSelected: count({ one: 'Place {count} component', many: 'Place {count} components' }),
  clearSelection: 'Clear selection',
  placeFailed: params('Could not place: {names}')
}
