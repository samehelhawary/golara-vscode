// Every directive a snippet writes is in the compiler's table, and every
// snippet that opens a block closes it.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const table = JSON.parse(readFileSync(new URL('../syntaxes/directives.json', import.meta.url), 'utf8'))
const snippets = JSON.parse(readFileSync(new URL('../snippets/katana.json', import.meta.url), 'utf8'))
const byName = new Map(table.map((d) => [d.name, d]))

test('snippet directives exist', () => {
  for (const [key, s] of Object.entries(snippets)) {
    for (const line of s.body) {
      for (const m of line.matchAll(/@(\w+)/g)) assert.ok(byName.has(m[1]), `${key}: @${m[1]} is not a directive`)
    }
  }
})

test('snippet blocks are closed', () => {
  for (const [key, s] of Object.entries(snippets)) {
    const used = s.body.flatMap((l) => [...l.matchAll(/@(\w+)/g)].map((m) => m[1]))
    const branches = new Set(used.flatMap((n) => byName.get(n).branches ?? []))
    for (const name of used) {
      const d = byName.get(name)
      if (branches.has(name)) continue // @empty inside @forelse
      if (d.kind === 'block' && !['section', 'push'].includes(name) || ['section', 'push'].includes(name) && s.body.length > 1) {
        assert.ok(used.includes(d.end), `${key}: @${name} without @${d.end}`)
      }
    }
  }
})
