import {
  inspectTarball,
  type TarballInspection
} from '@open-pencil/package-artifacts-tools/tarball'

/** Inspects every tarball, and fails with what is wrong in any of them. */
export async function inspectTarballs(tarballs: string[]): Promise<TarballInspection[]> {
  const inspections = await Promise.all(tarballs.map(inspectTarball))
  const diagnostics = inspections.flatMap(({ diagnostics }) => diagnostics)
  if (diagnostics.length > 0) {
    throw new Error(
      diagnostics
        .map(({ packageName, field, message }) => `${packageName}: ${field} ${message}`)
        .join('\n')
    )
  }
  return inspections
}
