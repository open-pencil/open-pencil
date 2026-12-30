import { expect, spyOn, test } from 'bun:test'

import { readFigFile } from '@open-pencil/core/io/formats/fig'

test('a file past 4 GiB is refused by its size, before any of it is read', async () => {
  const file = new File([], 'huge.fig')
  spyOn(file, 'size', 'get').mockReturnValue(2 ** 32)
  const read = spyOn(file, 'arrayBuffer')
  const slice = spyOn(file, 'slice')

  await expect(readFigFile(file)).rejects.toThrow('larger than 4 GB and cannot be opened')

  expect(read).not.toHaveBeenCalled()
  expect(slice).not.toHaveBeenCalled()
})
