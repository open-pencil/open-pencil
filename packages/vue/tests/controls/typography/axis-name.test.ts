import { expect, test } from 'bun:test'

import { fontAxisName } from '@open-pencil/vue/controls/typography'
import { messageStores } from '@open-pencil/vue/i18n'

const messages = {
  ...messageStores['panels/typography'].get(),
  axisWeight: 'Насыщенность',
  axisOpticalSize: 'Оптический размер'
}

test('standard font axes are named in the interface language, not by the font', () => {
  expect(fontAxisName(messages, 'wght', 'Weight')).toBe('Насыщенность')
  expect(fontAxisName(messages, 'opsz', 'Optical size')).toBe('Оптический размер')
})

test('an axis of the font’s own keeps the name the font gives it', () => {
  expect(fontAxisName(messages, 'CASL', 'Casual')).toBe('Casual')
})
