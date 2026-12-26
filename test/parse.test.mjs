// The parsers of golara's output, against the real golara when
// .dev/golara(.exe) or $GOLARA is there, and against samples.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseUsage, parseMakeCommands, createdFiles, groupOf, isInside } from '../src/parse.ts'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const golara = process.env.GOLARA || path.join(root, '.dev', process.platform === 'win32' ? 'golara.exe' : 'golara')
const real = existsSync(golara)
const help = (...args) => execFileSync(golara, args, { encoding: 'utf8' })

test('make:model --help: a name, its options, no common ones', { skip: !real && 'no golara' }, () => {
  const u = parseUsage(help('make:model', '--help'))
  assert.equal(u.takesName, true)
  assert.match(u.nameHelp, /name of the model/)
  const longs = u.options.map((o) => o.long)
  for (const want of ['all', 'controller', 'factory', 'migration', 'seed', 'resource', 'requests', 'test']) assert.ok(longs.includes(want), want)
  for (const not of ['help', 'quiet', 'verbose', 'env', 'ansi', 'no-interaction']) assert.ok(!longs.includes(not), not)
  assert.deepEqual(u.options.find((o) => o.long === 'migration'), { short: 'm', long: 'migration', value: undefined, description: 'Create a new migration file for the model' })
})

test('make:controller: options with values; make:session-table takes no name', { skip: !real && 'no golara' }, () => {
  const c = parseUsage(help('make:controller', '--help'))
  assert.equal(c.options.find((o) => o.long === 'model')?.value, 'MODEL')
  assert.ok(!c.options.some((o) => o.long === 'pest' || o.long === 'phpunit'), 'Go has one test runner')
  const t = parseUsage(help('make:session-table', '--help'))
  assert.equal(t.takesName, false)
})

test('golara --help lists the make: commands', { skip: !real && 'no golara' }, () => {
  const cmds = parseMakeCommands(help('--help'))
  assert.ok(cmds.length > 30, `${cmds.length}`)
  assert.deepEqual(cmds.find((c) => c.name === 'make:view'), { name: 'make:view', description: 'Create a new Katana template' })
  assert.ok(cmds.every((c) => c.name.startsWith('make:')))
})

test('createdFiles: absolute and relative paths', () => {
  const out = '\n   INFO  Model [C:\\app\\app\\models\\tag.go] created successfully.\n\n   INFO  Factory [database/factories/tag_factory.go] created successfully.\n   INFO  Nothing [x] already exists.\n'
  const files = createdFiles(out, path.resolve('/app'))
  assert.equal(files.length, 2)
  assert.equal(files[1], path.join(path.resolve('/app'), 'database/factories/tag_factory.go'))
})

test('groupOf and isInside', () => {
  assert.equal(groupOf('/'), '/')
  assert.equal(groupOf('/ideas/{idea}'), '/ideas')
  assert.equal(groupOf('/{locale}/x'), '/')
  assert.equal(groupOf('api/ping'), '/api')
  assert.equal(isInside(path.resolve('/a/b/c.go'), path.resolve('/a')), true)
  assert.equal(isInside(path.resolve('/ab/c.go'), path.resolve('/a')), false)
  assert.equal(isInside(path.resolve('/a'), path.resolve('/a')), false)
})
