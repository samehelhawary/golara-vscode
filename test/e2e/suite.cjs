// Runs inside VS Code: the extension talks to golara lsp for real.
const assert = require('node:assert/strict')
const path = require('node:path')
const Mocha = require('mocha')
const vscode = require('vscode')

const views = process.env.GOLARA_E2E_VIEWS
const app = path.dirname(path.dirname(views))
const fs = require('node:fs')
const http = require('node:http')

async function api() {
  return vscode.extensions.getExtension('samehelhawary.golara').activate()
}

function get(url) {
  return new Promise((resolve, reject) => {
    http.get(url, (res) => {
      let body = ''
      res.on('data', (c) => (body += c))
      res.on('end', () => resolve(body))
    }).on('error', reject)
  })
}

async function until(what, fn, ms = 20000) {
  const end = Date.now() + ms
  let last
  while (Date.now() < end) {
    try {
      const v = await fn()
      if (v) return v
    } catch (e) {
      last = e
    }
    await new Promise((r) => setTimeout(r, 200))
  }
  throw new Error(`timed out waiting for ${what}${last ? ': ' + last.message : ''}`)
}

async function open(rel) {
  const doc = await vscode.workspace.openTextDocument(path.join(views, rel))
  const editor = await vscode.window.showTextDocument(doc)
  return { doc, editor }
}

function tests() {
  suite('golara', function () {
    this.timeout(120000)

    test('a template is Katana', async () => {
      const { doc } = await open('ideas/index.katana.html')
      assert.equal(doc.languageId, 'katana')
      const ext = vscode.extensions.getExtension('samehelhawary.golara')
      await until('the extension to activate', () => ext.isActive)
    })

    test('components complete after <x-', async () => {
      const { doc, editor } = await open('ideas/index.katana.html')
      const end = doc.lineAt(doc.lineCount - 1).range.end
      await editor.edit((e) => e.insert(end, '\n<x-id'))
      const at = doc.lineAt(doc.lineCount - 1).range.end
      const list = await until('component completion', async () => {
        const l = await vscode.commands.executeCommand('vscode.executeCompletionItemProvider', doc.uri, at)
        return l.items.some((i) => (i.label.label ?? i.label) === 'idea.card') && l
      })
      assert.ok(list.items.some((i) => (i.label.label ?? i.label) === 'idea.modal'))
      await vscode.commands.executeCommand('workbench.action.files.revert')
    })

    test('errors show while typing and go when fixed', async () => {
      const { doc, editor } = await open('welcome.katana.html')
      await editor.edit((e) => e.insert(new vscode.Position(0, 0), '@if(broken\n'))
      const diags = await until('a katana diagnostic', () => {
        const d = vscode.languages.getDiagnostics(doc.uri).filter((x) => x.source === 'katana')
        return d.length > 0 && d
      })
      assert.equal(diags[0].range.start.line, 0)
      assert.match(diags[0].message, /not closed/)
      await editor.edit((e) => e.delete(new vscode.Range(0, 0, 1, 0)))
      await until('the diagnostic to go', () => vscode.languages.getDiagnostics(doc.uri).filter((x) => x.source === 'katana').length === 0)
      await vscode.commands.executeCommand('workbench.action.files.revert')
    })

    test('go to definition of a component', async () => {
      const { doc } = await open('ideas/index.katana.html')
      const line = [...Array(doc.lineCount).keys()].find((i) => doc.lineAt(i).text.includes('<x-idea.card'))
      const col = doc.lineAt(line).text.indexOf('<x-idea.card') + 5
      const locs = await until('a definition', async () => {
        const l = await vscode.commands.executeCommand('vscode.executeDefinitionProvider', doc.uri, new vscode.Position(line, col))
        return l.length > 0 && l
      })
      const target = (locs[0].targetUri ?? locs[0].uri).fsPath
      assert.ok(target.endsWith(path.join('components', 'idea', 'card.katana.html')), target)
    })

    test('open generated Go', async () => {
      await open('ideas/index.katana.html')
      await vscode.commands.executeCommand('golara.openGeneratedGo')
      await until('the generated file', () => vscode.window.activeTextEditor?.document.fileName.endsWith('zz_ideas_index.katana.go'))
    })

    test('the Routes view lists the routes, each with its line', async () => {
      const { routesView } = await api()
      await routesView.refresh()
      const routes = routesView.routes(app)
      assert.ok(routes, 'no routes for ' + app)
      const edit = routes.find((r) => r.name === 'profile.edit')
      assert.ok(edit, JSON.stringify(routes))
      assert.ok(vscode.Uri.parse(edit.file).fsPath.endsWith(path.join('routes', 'web.go')), edit.file)
      assert.equal(edit.line, 4)
      assert.ok(routes.some((r) => !r.name && r.uri === '/ideas'), 'an unnamed route')
    })

    test('routes/web.go changed on disk, not in the editor: the Routes view and go to definition follow it', async () => {
      const { routesView } = await api()
      const web = path.join(app, 'routes', 'web.go')
      const before = fs.readFileSync(web, 'utf8')
      const page = path.join(views, 'route-home.katana.html')
      fs.writeFileSync(page, '<a href="{{ route("home") }}">home</a>\n')
      try {
        await routesView.refresh()
        assert.equal(routesView.routes(app).find((r) => r.name === 'home').line, 4)
        const doc = await vscode.workspace.openTextDocument(page)
        await vscode.window.showTextDocument(doc)
        const definition = async () => {
          const locs = await vscode.commands.executeCommand('vscode.executeDefinitionProvider', doc.uri, new vscode.Position(0, 22))
          const loc = locs && locs[0]
          return loc ? (loc.range || loc.targetRange).start.line + 1 : 0
        }
        await until('the definition on line 4', async () => (await definition()) === 4)
        // Two routes above it, written by another program: no save in the editor.
        fs.writeFileSync(web, before.replace('func Web() {\n', 'func Web() {\n\t// r.Get("/a", h)\n\t// r.Get("/b", h)\n'))
        await until('the Routes view on line 6', async () => routesView.routes(app)?.find((r) => r.name === 'home')?.line === 6)
        await until('the definition on line 6', async () => (await definition()) === 6)
      } finally {
        fs.writeFileSync(web, before)
        await vscode.commands.executeCommand('workbench.action.closeActiveEditor')
        fs.rmSync(page, { force: true })
        await routesView.refresh()
      }
    })

    test('make:view creates the template and opens it; saving it generates its Go', async () => {
      const files = await vscode.commands.executeCommand('golara.make', { command: 'make:view', name: 'greeting', options: [] })
      const file = path.join(views, 'greeting.katana.html')
      const same = (a, b) => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase()
      assert.ok(files.length === 1 && same(files[0], file), JSON.stringify(files))
      assert.ok(same(vscode.window.activeTextEditor.document.fileName, file), vscode.window.activeTextEditor.document.fileName)
      const editor = vscode.window.activeTextEditor
      await editor.edit((e) => e.insert(new vscode.Position(0, 0), '<p>{{ "hi" }}</p>\n'))
      await editor.document.save()
      await (await api()).genOnSave()
      await until('zz_greeting.katana.go', () => fs.existsSync(path.join(views, 'zz_greeting.katana.go')))
    })

    test('serve runs the application and the status bar has its URL; stop stops it', async () => {
      const { serveState } = await api()
      await vscode.commands.executeCommand('golara.serve')
      const s = await until('the server', () => serveState().url && serveState(), 90000)
      assert.equal(s.url, 'http://127.0.0.1:18123')
      assert.equal(await get(s.url), 'fake app')
      await vscode.commands.executeCommand('golara.stopServe')
      await until('serve to stop', () => !serveState().running)
      await until('the port to close', () => get(s.url).then(() => false, () => true))
    })

    const docsTest = process.env.GOLARA_E2E_DOCS ? test : test.skip

    docsTest('the hover of @foreach links to the docs, and the link opens their preview', async () => {
      const { doc } = await open('ideas/index.katana.html')
      const line = [...Array(doc.lineCount).keys()].find((i) => doc.lineAt(i).text.includes('@foreach'))
      const col = doc.lineAt(line).text.indexOf('@foreach') + 2
      const md = await until('a docs link', async () => {
        const hovers = await vscode.commands.executeCommand('vscode.executeHoverProvider', doc.uri, new vscode.Position(line, col))
        const texts = hovers.flatMap((h) => h.contents.map((c) => (typeof c === 'string' ? c : c.value)))
        return texts.find((t) => t.includes('Read the docs'))
      }, 60000)
      assert.match(md, /Katana directive reference › @foreach/)
      const args = JSON.parse(decodeURIComponent(/command:golara\.openDocs\?([^)]+)\)/.exec(md)[1]))
      await vscode.commands.executeCommand('golara.openDocs', ...args)
      await until('the preview of katana-directives.md', () =>
        vscode.window.tabGroups.all.flatMap((g) => g.tabs).some((t) => /Preview katana-directives\.md/.test(t.label)),
      )
    })

    docsTest('the Go code of a template completes from its types', async () => {
      const file = path.join(views, 'ideas', 'typed.katana.html')
      fs.writeFileSync(file, '@use("example.com/app/app/models")\n@props(idea *models.Idea)\n<h1>{{ idea.Title }}</h1>\n')
      const { doc } = await open('ideas/typed.katana.html')
      const col = doc.lineAt(2).text.indexOf('idea.') + 'idea.'.length
      const labels = await until('typed completion', async () => {
        const list = await vscode.commands.executeCommand('vscode.executeCompletionItemProvider', doc.uri, new vscode.Position(2, col), '.')
        const ls = list.items.map((i) => (typeof i.label === 'string' ? i.label : i.label.label))
        return ls.includes('Title') && ls
      }, 90000)
      for (const want of ['ID', 'Title', 'Summary']) assert.ok(labels.includes(want), `${want} in ${labels}`)
    })

    docsTest('Search Docs finds a page and opens it', async () => {
      await vscode.commands.executeCommand('workbench.action.closeAllEditors')
      await vscode.commands.executeCommand('golara.searchDocs', 'route model binding')
      await new Promise((r) => setTimeout(r, 500))
      await vscode.commands.executeCommand('workbench.action.acceptSelectedQuickOpenItem')
      await until('the preview of routing.md', () =>
        vscode.window.tabGroups.all.flatMap((g) => g.tabs).some((t) => /Preview routing\.md/.test(t.label)),
      )
    })

    test('hover explains a directive', async () => {
      const { doc } = await open('ideas/index.katana.html')
      const line = [...Array(doc.lineCount).keys()].find((i) => doc.lineAt(i).text.includes('@foreach'))
      const col = doc.lineAt(line).text.indexOf('@foreach') + 2
      const hovers = await until('a hover', async () => {
        const h = await vscode.commands.executeCommand('vscode.executeHoverProvider', doc.uri, new vscode.Position(line, col))
        return h.length > 0 && h
      })
      const text = hovers.flatMap((h) => h.contents.map((c) => c.value ?? String(c))).join('\n')
      assert.match(text, /\*\*@foreach\*\*/)
    })

    test('Migrate runs the application\'s migrate in its root', async () => {
      const marker = path.join(app, 'migrate.ran')
      const ended = new Promise((resolve) => {
        const sub = vscode.tasks.onDidEndTaskProcess((e) => {
          if (e.execution.task.name === 'migrate') {
            sub.dispose()
            resolve(e.exitCode)
          }
        })
      })
      await vscode.commands.executeCommand('golara.migrate')
      assert.equal(await ended, 0)
      assert.ok(fs.existsSync(marker), 'migrate ran in the app root')
    })

    test('golara dock: application commands and the test task run in the app container', async () => {
      const golara = vscode.workspace.getConfiguration('golara').get('path')
      const ext = await api()
      assert.deepEqual(await ext.appCommandLine(app, ['migrate']), { command: 'go', args: ['run', './cmd/app', 'migrate'] })
      const compose = path.join(app, 'compose.yaml')
      fs.writeFileSync(compose, '# The Docker development environment of app, written by\n# "golara dock:install".\nservices:\n  app:\n    build:\n      context: ./docker/dev\n')
      try {
        assert.deepEqual(await ext.appCommandLine(app, ['migrate', '--force']), { command: golara, args: ['dock', 'app', 'migrate', '--force'] })
        const tasks = await vscode.tasks.fetchTasks({ type: 'golara' })
        const t = tasks.find((x) => x.definition.task === 'test')
        assert.ok(t, 'a test task')
        // A shell task: the terminal shows golara dock test, not the program's full path.
        const value = (x) => (typeof x === 'string' ? x : x.value)
        assert.equal(value(t.execution.command), golara)
        assert.deepEqual(t.execution.args.map(value), ['dock', 'test'])
        // The containers are not running: a save still generates the views here.
        const { doc, editor } = await open('ideas/index.katana.html')
        await editor.edit((e) => e.insert(new vscode.Position(0, 0), '<p>dock</p>\n'))
        await doc.save()
        await new Promise((r) => setTimeout(r, 500))
        await ext.genOnSave()
        await editor.edit((e) => e.delete(new vscode.Range(0, 0, 1, 0)))
        await doc.save()
        await new Promise((r) => setTimeout(r, 500))
        await ext.genOnSave()
        // golara.dock off: back on this machine.
        await vscode.workspace.getConfiguration('golara').update('dock', 'off', vscode.ConfigurationTarget.Global)
        assert.deepEqual(await ext.appCommandLine(app, ['migrate']), { command: 'go', args: ['run', './cmd/app', 'migrate'] })
      } finally {
        await vscode.workspace.getConfiguration('golara').update('dock', undefined, vscode.ConfigurationTarget.Global)
        fs.rmSync(compose, { force: true })
      }
    })

    // Last: its dialog is left open.
    test('Generate models runs in the package with //golara:model, not the app root', async () => {
      const models = path.join(app, 'app', 'models')
      const note = path.join(models, 'note.go')
      const out = path.join(models, 'zz_generated_models.go')
      fs.writeFileSync(note, 'package models\n\nimport "github.com/samehelhawary/golara-framework/database/strata"\n\n//golara:model notimestamps\ntype Note struct {\n\tstrata.Model\n\tID    int64  `db:"id"`\n\tTitle string `db:"title"`\n}\n')
      try {
        assert.equal(await vscode.commands.executeCommand('golara.gen', 'models'), true)
        assert.ok(fs.existsSync(out), 'no zz_generated_models.go in app/models')
        assert.ok(!fs.existsSync(path.join(app, 'zz_generated_models.go')), 'generated at the app root')
      } finally {
        fs.rmSync(note, { force: true })
        fs.rmSync(out, { force: true })
      }
    })

    test('Fresh Migrate asks first, and runs nothing without an answer', async () => {
      let started = false
      const sub = vscode.tasks.onDidStartTask(() => (started = true))
      void vscode.commands.executeCommand('golara.migrateFresh')
      await new Promise((r) => setTimeout(r, 3000))
      sub.dispose()
      assert.equal(started, false)
      assert.equal(fs.existsSync(path.join(app, 'migrate-fresh.ran')), false)
    })
  })
}

exports.run = function () {
  const mocha = new Mocha({ ui: 'tdd', color: false, timeout: 60000 })
  mocha.suite.emit('pre-require', global, 'suite', mocha)
  tests()
  return new Promise((resolve, reject) => mocha.run((failures) => (failures ? reject(new Error(`${failures} failed`)) : resolve())))
}
