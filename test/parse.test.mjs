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

import { headingSlug, findDirective, findHeading, directiveCandidates } from '../src/parse.ts'

test('headingSlug as the Markdown preview makes them', () => {
  assert.equal(headingSlug('Route model binding'), 'route-model-binding')
  assert.equal(headingSlug('5. The routes'), '5-the-routes')
  assert.equal(headingSlug('`@foreach` and loop'), 'foreach-and-loop')
  assert.equal(headingSlug('Views and Katana'), 'views-and-katana')
})

test('findDirective: prose before code, whole names, any case', () => {
  const md = '# Views\n\n## A\n\n```\n@foreach(x as y)\n```\n\n## Loops\n\nUse `@foreach` or @forelse.\n\n## Csrf\n\n```\n@CSRF\n```\n'
  assert.deepEqual(findDirective(md, 'foreach'), { heading: 'Loops', line: 11 })
  assert.deepEqual(findDirective(md, 'forelse'), { heading: 'Loops', line: 11 })
  assert.deepEqual(findDirective(md, 'csrf'), { heading: 'Csrf', line: 16 })
  assert.equal(findDirective(md, 'for'), undefined)
})

// The framework's pages: $GOLARA_FRAMEWORK, else a checkout beside this repo.
const framework = process.env.GOLARA_FRAMEWORK || path.join(root, '..', 'golang-framework')
const viewsPage = path.join(framework, 'site', 'content', 'basics', 'views.md')
test('the real views page explains the common directives', { skip: !existsSync(viewsPage) && 'no framework checkout' }, async () => {
  const md = (await import('node:fs')).readFileSync(viewsPage, 'utf8')
  assert.equal(findDirective(md, 'foreach')?.heading, 'Loops')
  for (const d of ['if', 'csrf', 'props', 'extends', 'section', 'yield', 'include', 'can', 'auth', 'error', 'method', 'push', 'stack']) {
    assert.ok(findDirective(md, d), d)
  }
})

test('findHeading: the first heading naming the directive', () => {
  const md = '# R\n\n### @switch\n\n`@break` ends a case.\n\n```\n### @x\n```\n\n### @break and @continue\n'
  assert.deepEqual(findHeading(md, 'break'), { heading: '@break and @continue', line: 11 })
  assert.deepEqual(findHeading(md, 'continue')?.heading, '@break and @continue')
  assert.equal(findHeading(md, 'x'), undefined)
  assert.equal(findHeading(md, 'swit'), undefined)
})

const referencePage = path.join(framework, 'site', 'content', 'basics', 'katana-directives.md')
test('the real directive reference links every directive', { skip: !existsSync(referencePage) && 'no framework checkout' }, async () => {
  const md = (await import('node:fs')).readFileSync(referencePage, 'utf8')
  const link = (name) => {
    for (const n of directiveCandidates(name)) {
      const at = findHeading(md, n) ?? findDirective(md, n)
      if (at) return at.heading
    }
  }
  const directives = JSON.parse(help('lsp', '--directives'))
  assert.equal(directives.length > 100, true)
  for (const d of directives) assert.ok(link(d.name), d.name)
  assert.equal(link('break'), '@break and @continue')
  assert.equal(link('endif'), '@if')
  assert.equal(link('elsePush'), '@pushIf')
  assert.equal(link('endComponentFirst'), '@componentFirst')
  assert.equal(link('stop'), '@section')
  assert.equal(link('includeWhen'), '@includeIf, @includeWhen and @includeUnless')
  assert.equal(link('dd'), '@dump and @dd')
})

test('directiveCandidates: a closer or a branch also looks up its opener', () => {
  assert.deepEqual(directiveCandidates('endcanany'), ['endcanany', 'canany'])
  assert.deepEqual(directiveCandidates('elsePushIf'), ['elsePushIf', 'pushIf'])
  assert.deepEqual(directiveCandidates('foreach'), ['foreach'])
  assert.deepEqual(directiveCandidates('else'), ['else'])
})
