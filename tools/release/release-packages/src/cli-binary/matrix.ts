#!/usr/bin/env bun
import { cliPlatforms } from './catalog'

/** Prints the platforms a workflow runs programs on, each with its runner. */
console.log(JSON.stringify(cliPlatforms.map(({ name, runner }) => ({ name, runner }))))
