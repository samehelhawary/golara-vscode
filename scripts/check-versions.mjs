#!/usr/bin/env node
// Checks that everything that states the version states the same one: package.json,
// package-lock.json and, for a release, a heading of the changelog and the tag.
//
//   node scripts/check-versions.mjs [tag]
//
// "(unreleased)" in the changelog's heading is fine between releases; a release (a tag
// is given) needs the heading of its version without it.

import * as fs from 'node:fs'
import * as path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8')

/** The changelog's heading for `version`: `## 0.1.0 — 2026-12-27` or `## 0.1.0 (unreleased)`. */
export function changelogHeading(changelog, version) {
  const escaped = version.replace(/[.+]/g, '\\$&')
  return changelog.match(new RegExp(`^##\\s+\\[?v?${escaped}\\]?(\\s.*)?$`, 'm'))?.[0]
}

/** What disagrees, as sentences; empty when everything agrees. */
export function problems({ extension, lock, changelog, tag }) {
  const found = []
  if (lock !== extension) found.push(`package-lock.json says ${lock}, package.json says ${extension}`)
  if (tag !== undefined) {
    if (tag !== `v${extension}`) found.push(`the tag is ${tag}, the version is ${extension} (expected v${extension})`)
    const heading = changelogHeading(changelog, extension)
    if (!heading) found.push(`CHANGELOG.md has no heading for ${extension}`)
    else if (/unreleased/i.test(heading)) found.push(`CHANGELOG.md still calls ${extension} unreleased`)
  }
  return found
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const pkg = JSON.parse(read('package.json'))
  const lock = JSON.parse(read('package-lock.json'))
  const found = problems({ extension: pkg.version, lock: lock.packages?.[''].version ?? lock.version, changelog: read('CHANGELOG.md'), tag: process.argv[2] })
  for (const p of found) console.error(p)
  if (found.length) process.exit(1)
  console.log(`version ${pkg.version}${process.argv[2] ? `, tag ${process.argv[2]}` : ''}: consistent`)
}
