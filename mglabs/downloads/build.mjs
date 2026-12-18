import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const [, , dir, version] = process.argv
if (!dir || !/^\d+\.\d+\.\d+$/.test(version))
  throw Error('Usage: node build.mjs <installer-directory> <version>')
const checksums = []
function installer(platform, extension, label) {
  const file = `OpenPencil-MGLabs_${version}_${platform}.${extension}`
  const bytes = readFileSync(join(dir, file))
  if (!bytes.length) throw Error(file)
  checksums.push(createHash('sha256').update(bytes).digest('hex') + '  ' + file)
  return `<a download href="/downloads/${file}"><span>${label}<small>${extension.toUpperCase()} · ${(bytes.length / 1000000).toFixed(1)} MB</small></span><svg aria-hidden="true"><use href="#download"/></svg></a>`
}
const files = {
  version,
  mac:
    installer('macos-apple-silicon', 'dmg', 'Apple Silicon · ARM64') +
    installer('macos-intel', 'dmg', 'Intel'),
  windows:
    installer('windows-x64', 'exe', 'Intel / AMD · x64') +
    installer('windows-arm64', 'exe', 'ARM64'),
  linux: ['x64', 'arm64']
    .map(
      (arch) =>
        installer('linux-' + arch, 'deb', 'Ubuntu / Debian · ' + arch) +
        installer('linux-' + arch, 'rpm', 'Fedora / RHEL · ' + arch)
    )
    .join('')
}
const template = readFileSync(new URL('index.html', import.meta.url), 'utf8')
writeFileSync(
  join(dir, 'index.html'),
  template.replace(/{{(\w+)}}/g, (_, key) => files[key])
)
writeFileSync(join(dir, 'SHA256SUMS'), checksums.sort().join('\n') + '\n')
