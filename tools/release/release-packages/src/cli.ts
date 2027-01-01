#!/usr/bin/env bun

import { join } from 'node:path'

import { defineCommand, runMain } from 'citty'

import { resolveWorkspaceRoot } from '@open-pencil/package-artifacts-tools'

import {
  CLI_PROGRAMS_FOLDER,
  programNoticesPath,
  programPath,
  declaredPlatforms,
  selectPlatforms
} from './cli-binary/catalog'
import { compileCLI } from './cli-binary/compile'
import { fetchBunLicense, programNotices } from './cli-binary/notices'
import { NOTICED_ARTIFACTS } from './notices/artifacts'
import { writeReleaseNotices } from './notices/rust'
import { adoptPublishedReleaseArtifacts, releaseSourceFromEnv } from './resume'
import {
  buildReleasePackages,
  packReleasePackages,
  prepareReleasePackages,
  publishReleasePackages
} from './workflow'

function command(name: string, description: string, execute: (root: string) => Promise<unknown>) {
  return defineCommand({
    meta: { name, description },
    args: { root: { type: 'string', description: 'Explicit workspace root' } },
    async run({ args }) {
      await execute(await resolveWorkspaceRoot(process.cwd(), args.root))
    }
  })
}

await runMain(
  defineCommand({
    meta: { name: 'release-packages', description: 'Build and publish verified npm packages' },
    subCommands: {
      build: command('build', 'Build public packages in dependency order', buildReleasePackages),
      notices: command(
        'notices',
        'Write the third-party notices of the Rust crates compiled into shipped binaries',
        (root) => writeReleaseNotices(root, NOTICED_ARTIFACTS)
      ),
      'compile-cli': defineCommand({
        meta: { name: 'compile-cli', description: 'Compile the built CLI into one program' },
        args: {
          root: { type: 'string', description: 'Explicit workspace root' },
          outfile: { type: 'string', description: 'Program to write', required: true },
          target: { type: 'string', description: 'Bun compile target (default: this machine)' }
        },
        async run({ args }) {
          const root = await resolveWorkspaceRoot(process.cwd(), args.root)
          await compileCLI({ root, outfile: args.outfile, target: args.target })
        }
      }),
      'compile-cli-programs': defineCommand({
        meta: {
          name: 'compile-cli-programs',
          description: 'Compile the built CLI for the platforms it ships on'
        },
        args: {
          root: { type: 'string', description: 'Explicit workspace root' },
          outdir: { type: 'string', description: 'Output folder', default: CLI_PROGRAMS_FOLDER },
          platforms: {
            type: 'string',
            description:
              'Comma-separated names, a group, or `declared` for those the workspace ships',
            default: 'all'
          },
          notices: {
            type: 'boolean',
            description: "Write each program's third-party notices beside it; run notices first",
            default: false
          }
        },
        async run({ args }) {
          const root = await resolveWorkspaceRoot(process.cwd(), args.root)
          const platforms =
            args.platforms === 'declared'
              ? declaredPlatforms(root)
              : selectPlatforms(args.platforms)
          const bunLicense = args.notices && platforms.length > 0 ? await fetchBunLicense() : null
          for (const platform of platforms) {
            const outfile = join(args.outdir, programPath(platform))
            const files = await compileCLI({ root, outfile, target: platform.target })
            if (bunLicense === null) continue
            const notices = programNotices({ root, files, bunLicense })
            await Bun.write(join(args.outdir, programNoticesPath(platform)), notices)
          }
        }
      }),
      prepare: command(
        'prepare',
        'Prepare transparent publish directories',
        prepareReleasePackages
      ),
      pack: command('pack', 'Pack and validate release package artifacts', packReleasePackages),
      resume: command(
        'resume',
        "Use the registry's tarballs for versions this release tag already published",
        (root) => adoptPublishedReleaseArtifacts(root, releaseSourceFromEnv())
      ),
      publish: command(
        'publish',
        'Publish the exact verified package artifacts',
        publishReleasePackages
      )
    }
  })
)
