// Tokenizes Katana with the real HTML and Go grammars of the installed
// VS Code (found from `code` on PATH, or $VSCODE_EXTENSIONS), and checks
// the scopes the Katana grammar gives.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync, readdirSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'
import vsctm from 'vscode-textmate'
import oniguruma from 'vscode-oniguruma'
import { files } from '../scripts/grammar.mjs'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const require = createRequire(import.meta.url)

function vscodeExtensions() {
  if (process.env.VSCODE_EXTENSIONS) return process.env.VSCODE_EXTENSIONS
  const where = execFileSync(process.platform === 'win32' ? 'where' : 'which', ['code'], { encoding: 'utf8' }).split(/\r?\n/)[0].trim()
  const install = path.dirname(path.dirname(where)) // …/Microsoft VS Code
  const candidates = [path.join(install, 'resources/app/extensions')]
  for (const d of readdirSync(install)) candidates.push(path.join(install, d, 'resources/app/extensions'))
  const found = candidates.find((c) => existsSync(path.join(c, 'html/syntaxes/html.tmLanguage.json')))
  if (!found) throw new Error('VS Code grammars not found; set VSCODE_EXTENSIONS')
  return found
}

const ext = vscodeExtensions()
const grammarFiles = {
  'text.html.katana': path.join(root, 'syntaxes/katana.tmLanguage.json'),
  'katana.injection': path.join(root, 'syntaxes/katana.injection.tmLanguage.json'),
  'text.html.basic': path.join(ext, 'html/syntaxes/html.tmLanguage.json'),
  'source.go': path.join(ext, 'go/syntaxes/go.tmLanguage.json'),
}

const wasm = readFileSync(require.resolve('vscode-oniguruma/release/onig.wasm')).buffer
await oniguruma.loadWASM(wasm)
const registry = new vsctm.Registry({
  onigLib: Promise.resolve({ createOnigScanner: (p) => new oniguruma.OnigScanner(p), createOnigString: (s) => new oniguruma.OnigString(s) }),
  loadGrammar: async (scope) => {
    const file = grammarFiles[scope]
    if (!file) return null // css, js…: not needed here
    return vsctm.parseRawGrammar(readFileSync(file, 'utf8'), file)
  },
  getInjections: (scope) => (scope === 'text.html.katana' ? ['katana.injection'] : undefined),
})
const grammar = await registry.loadGrammar('text.html.katana')

// tokens returns [text, scopes] for each token of the source.
function tokens(src) {
  const out = []
  let stack = vsctm.INITIAL
  for (const line of src.split('\n')) {
    const r = grammar.tokenizeLine(line, stack)
    for (const t of r.tokens) out.push([line.slice(t.startIndex, t.endIndex), t.scopes])
    stack = r.ruleStack
  }
  return out
}

// scopesOf finds the token with exactly this text and returns its scopes.
function scopesOf(src, text, nth = 0) {
  const found = tokens(src).filter(([t]) => t === text)
  assert.ok(found[nth], `no token ${JSON.stringify(text)} in ${JSON.stringify(src)}:\n${tokens(src).map(([t, s]) => `${JSON.stringify(t)} ${s.slice(1).join(' ')}`).join('\n')}`)
  return found[nth][1].join(' ')
}

test('generated files are up to date with directives.json', () => {
  for (const [name, body] of Object.entries(files())) {
    assert.equal(readFileSync(path.join(root, name), 'utf8'), body, `${name} is stale: run npm run sync`)
  }
})

test('directives.json matches the golara binary, when there is one', (t) => {
  let table
  try {
    table = execFileSync(process.execPath, [path.join(root, 'scripts/print-directives.mjs')], { encoding: 'utf8' })
  } catch {
    t.skip('no golara with lsp --directives')
    return
  }
  assert.equal(readFileSync(path.join(root, 'syntaxes/directives.json'), 'utf8'), table, 'run npm run sync')
})

test('echo is Go', () => {
  const src = '<p>{{ idea.Title }}</p>'
  assert.match(scopesOf(src, '{{'), /punctuation\.section\.embedded\.begin\.katana/)
  assert.match(scopesOf(src, 'idea'), /meta\.embedded\.expression\.katana source\.go/)
  assert.match(scopesOf(src, '}}'), /punctuation\.section\.embedded\.end\.katana/)
  assert.match(scopesOf(src, 'p'), /entity\.name\.tag\.html/)
})

test('raw echo and Go strings', () => {
  const src = '{!! markdown("a }} b") !!}'
  assert.match(scopesOf(src, '{!!'), /meta\.echo\.raw\.katana/)
  assert.match(scopesOf(src, '!!}'), /punctuation\.section\.embedded\.end\.katana/)
  assert.doesNotMatch(scopesOf(src, '!!}'), /string/)
})

test('comment hides everything', () => {
  const src = '{{-- @if(x) {{ y }} --}}<b>'
  assert.match(scopesOf(src, ' @if(x) {{ y }} '), /comment\.block\.katana/)
  assert.match(scopesOf(src, 'b'), /entity\.name\.tag\.html/)
})

test('directives with arguments, nested parens', () => {
  const src = '@if(len(ideas) > 0) a @elseif (ok) b @else c @endif'
  assert.match(scopesOf(src, 'if'), /keyword\.control\.directive\.katana/)
  assert.match(scopesOf(src, 'len'), /source\.go/)
  assert.match(scopesOf(src, 'elseif'), /keyword\.control\.directive\.katana/)
  assert.match(scopesOf(src, 'else'), /keyword\.control\.directive\.katana/)
  assert.match(scopesOf(src, 'endif'), /keyword\.control\.directive\.katana/)
  assert.doesNotMatch(scopesOf(src, ' a '), /source\.go/)
})

test('inline directives', () => {
  const src = '<form>@csrf @method("PATCH")</form>'
  assert.match(scopesOf(src, 'csrf'), /support\.function\.directive\.katana/)
  assert.match(scopesOf(src, 'method'), /support\.function\.directive\.katana/)
})

test('e-mail addresses and unknown names are text', () => {
  const src = 'joe@else.com and @nosuch'
  assert.ok(!tokens(src).some(([, s]) => s.some((x) => x.includes('directive'))), 'no directive scopes')
})

test('escapes stay literal', () => {
  const src = '@{{ name }} @@if'
  assert.match(scopesOf(src, '@'), /constant\.character\.escape\.katana/)
  assert.ok(!tokens(src).some(([, s]) => s.some((x) => x.includes('source.go'))), 'no Go in escaped echo')
  assert.ok(!tokens(src).some(([t, s]) => t === 'if' && s.some((x) => x.includes('directive'))), '@@if is not a directive')
})

test('verbatim is raw', () => {
  const src = '@verbatim\n{{ x }} @if\n@endverbatim'
  assert.match(scopesOf(src, '{{ x }} @if'), /meta\.verbatim\.katana/)
  assert.match(scopesOf(src, 'endverbatim'), /keyword\.control\.directive\.katana/)
})

test('go block is Go', () => {
  const src = '@go\nx := 1\n@endgo'
  assert.match(scopesOf(src, 'x'), /meta\.embedded\.block\.go\.katana/)
})

test('component tags bind Go, Alpine binds stay HTML', () => {
  const src = '<x-idea.card :idea="idea" :$user class="mt-4" /><div :class="{ open: o }"></div>'
  assert.match(scopesOf(src, 'x-idea.card'), /entity\.name\.tag\.component\.katana/)
  assert.match(scopesOf(src, 'idea', 1), /meta\.embedded\.expression\.katana source\.go/)
  assert.match(scopesOf(src, 'user'), /entity\.other\.attribute-name\.bound\.katana/)
  assert.match(scopesOf(src, 'class'), /entity\.other\.attribute-name/)
  assert.ok(!tokens(src).some(([t, s]) => t.includes('open') && s.some((x) => x.includes('source.go'))), 'Alpine :class is not Go')
})

test('echo inside an attribute', () => {
  const src = '<a href="{{ route("ideas.show", idea.ID) }}">'
  assert.match(scopesOf(src, 'route'), /source\.go/)
})

// Every template of the Idea app (test/fixtures/idea, copied from the
// course's gfs-idea at ep-42) tokenizes without leaving a Katana rule
// open: a rule that never ends would colour the rest of the file wrong.
function walk(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : e.name.endsWith('.katana.html') ? [path.join(dir, e.name)] : []))
}

test('real templates close every Katana rule', () => {
  const list = walk(path.join(root, 'test/fixtures'))
  assert.ok(list.length >= 40, `${list.length} fixtures`)
  for (const file of list) {
    const src = readFileSync(file, 'utf8').replace(/\r\n/g, '\n')
    let stack = vsctm.INITIAL
    const lines = src.split('\n')
    lines.forEach((line, i) => {
      const r = grammar.tokenizeLine(line, stack)
      stack = r.ruleStack
      // An echo never spans more than a few lines in these templates.
      const open = grammar.tokenizeLine('', stack).tokens[0].scopes.filter((s) => /\.katana$/.test(s) && s !== 'text.html.katana')
      if (open.some((s) => s.startsWith('meta.echo'))) {
        const next = lines.slice(i + 1, i + 4).join('\n')
        assert.ok(/\}\}|!!\}/.test(next), `${path.relative(root, file)}:${i + 1}: echo left open`)
      }
    })
    const end = grammar.tokenizeLine('', stack).tokens[0].scopes
    assert.deepEqual(end.filter((s) => /katana/.test(s) && s !== 'text.html.katana'), [], `${path.relative(root, file)} ends inside ${end.join(' ')}`)
  }
})
