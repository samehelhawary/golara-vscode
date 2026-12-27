// Runs inside a VS Code with the packaged extension installed, on an
// application made by "golara new --auth=katana" (run-fresh.mjs).
const assert = require('node:assert/strict')
const path = require('node:path')
const fs = require('node:fs')
const http = require('node:http')
const Mocha = require('mocha')
const vscode = require('vscode')

const app = process.env.GOLARA_FRESH_APP
const views = path.join(app, 'resources', 'views')

function get(url) {
  return new Promise((resolve, reject) => {
    http.get(url, (res) => {
      let body = ''
      res.on('data', (c) => (body += c))
      res.on('end', () => resolve({ status: res.statusCode, body }))
    }).on('error', reject)
  })
}

async function until(what, fn, ms = 30000) {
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
  const doc = await vscode.workspace.openTextDocument(path.join(app, rel))
  const editor = await vscode.window.showTextDocument(doc)
  return { doc, editor }
}

const label = (i) => (typeof i.label === 'string' ? i.label : i.label.label)

async function complete(doc, pos, what, want, trigger) {
  return until(what, async () => {
    const l = await vscode.commands.executeCommand('vscode.executeCompletionItemProvider', doc.uri, pos, trigger)
    const ls = l.items.map(label)
    return want.every((w) => ls.includes(w)) && ls
  }, 90000)
}

// Types text at the end of a template and returns the position after it.
async function append(rel, text) {
  const { doc, editor } = await open(rel)
  const end = doc.lineAt(doc.lineCount - 1).range.end
  await editor.edit((e) => e.insert(end, text))
  return { doc, at: doc.lineAt(doc.lineCount - 1).range.end }
}

const revert = () => vscode.commands.executeCommand('workbench.action.files.revert')

function lineOf(doc, text) {
  const line = [...Array(doc.lineCount).keys()].find((i) => doc.lineAt(i).text.includes(text))
  return new vscode.Position(line, doc.lineAt(line).text.indexOf(text))
}

function tests() {
  suite('a fresh golara new app', function () {
    this.timeout(180000)

    test('the installed extension is the packaged 0.1.0 and a template is Katana', async () => {
      const ext = vscode.extensions.getExtension('samehelhawary.golara')
      assert.equal(ext.packageJSON.version, '0.1.0')
      const { doc } = await open('resources/views/dashboard.katana.html')
      assert.equal(doc.languageId, 'katana')
      await until('the extension to activate', () => ext.isActive)
    })

    test('directives complete after @', async () => {
      const { doc, at } = await append('resources/views/dashboard.katana.html', '\n@fore')
      await complete(doc, at, 'directive completion', ['@foreach', '@forelse'])
      await revert()
    })

    test('the app\'s components complete after <x-, and their props as attributes', async () => {
      let { doc, at } = await append('resources/views/dashboard.katana.html', '\n<x-')
      await complete(doc, at, 'component completion', ['primary-button', 'text-input', 'input-error', 'dropdown-link'])
      await revert()
      ;({ doc, at } = await append('resources/views/dashboard.katana.html', '\n<x-input-error '))
      await complete(doc, at, 'prop completion', ['field', 'bag'])
      await revert()
    })

    test('route names complete inside route("")', async () => {
      const { doc, at } = await append('resources/views/dashboard.katana.html', '\n{{ route("')
      await complete(doc, at, 'route name completion', ['profile.edit', 'login', 'dashboard', 'password.reset'])
      await revert()
    })

    test('an error shows while typing and goes when fixed', async () => {
      const { doc, editor } = await open('resources/views/welcome.katana.html')
      await editor.edit((e) => e.insert(new vscode.Position(0, 0), '@if(broken\n'))
      const diags = await until('a katana diagnostic', () => {
        const d = vscode.languages.getDiagnostics(doc.uri).filter((x) => x.source === 'katana')
        return d.length > 0 && d
      })
      assert.equal(diags[0].range.start.line, 0)
      await editor.edit((e) => e.delete(new vscode.Range(0, 0, 1, 0)))
      await until('the diagnostic to go', () => vscode.languages.getDiagnostics(doc.uri).filter((x) => x.source === 'katana').length === 0)
      await revert()
    })

    test('the unchanged templates have no errors', async () => {
      for (const rel of ['dashboard', 'welcome', 'profile/edit', 'layouts/app', 'auth/login']) {
        const { doc } = await open(`resources/views/${rel}.katana.html`)
        await new Promise((r) => setTimeout(r, 300))
        const d = vscode.languages.getDiagnostics(doc.uri).filter((x) => x.source === 'katana')
        assert.deepEqual(d.map((x) => x.message), [], rel)
      }
    })

    test('go to definition: a component, a route name, a layout', async () => {
      const def = async (doc, pos) => {
        const l = await until('a definition', async () => {
          const r = await vscode.commands.executeCommand('vscode.executeDefinitionProvider', doc.uri, pos)
          return r.length > 0 && r
        })
        return { file: (l[0].targetUri ?? l[0].uri).fsPath, line: (l[0].targetRange ?? l[0].range).start.line }
      }
      const { doc } = await open('resources/views/profile/partials/update-profile-information-form.katana.html')
      let at = lineOf(doc, '<x-primary-button')
      let d = await def(doc, at.translate(0, 5))
      assert.ok(d.file.endsWith(path.join('components', 'primary-button.katana.html')), d.file)
      at = lineOf(doc, 'profile.update')
      d = await def(doc, at.translate(0, 3))
      assert.ok(d.file.endsWith(path.join('routes', 'web.go')), d.file)
      assert.match(fs.readFileSync(d.file, 'utf8').split(/\r?\n/)[d.line], /As\("profile\.update"\)/)
      const dash = (await open('resources/views/dashboard.katana.html')).doc
      at = lineOf(dash, 'layouts.app')
      d = await def(dash, at.translate(0, 3))
      assert.ok(d.file.endsWith(path.join('layouts', 'app.katana.html')), d.file)
    })

    test('typed completion: a view\'s props, and a model\'s fields and methods', async () => {
      let { doc, at } = await append('resources/views/profile/partials/update-profile-information-form.katana.html', '\n{{ ')
      await complete(doc, at, 'the props in scope', ['name', 'email', 'verified', 'route', 'old'])
      await revert()
      const file = path.join(views, 'typed-check.katana.html')
      fs.writeFileSync(file, '@use("blog/app/models")\n@props(user *models.User)\n<p>{{ user.Name }}</p>\n')
      try {
        ;({ doc } = await open('resources/views/typed-check.katana.html'))
        const pos = lineOf(doc, 'user.').translate(0, 'user.'.length)
        await complete(doc, pos, 'the fields of models.User', ['Name', 'Email', 'EmailVerifiedAt', 'ID', 'AuthIdentifier'], '.')
      } finally {
        await vscode.commands.executeCommand('workbench.action.closeActiveEditor')
        fs.rmSync(file)
      }
    })

    test('hover on @csrf explains it and links to the directive reference', async () => {
      const { doc } = await open('resources/views/profile/partials/update-profile-information-form.katana.html')
      const pos = lineOf(doc, '@csrf').translate(0, 2)
      const text = await until('a hover with a docs link', async () => {
        const h = await vscode.commands.executeCommand('vscode.executeHoverProvider', doc.uri, pos)
        const t = h.flatMap((x) => x.contents.map((c) => c.value ?? String(c))).join('\n')
        return t.includes('Read the docs') && t
      }, 60000)
      assert.match(text, /\*\*@csrf\*\*/)
      assert.match(text, /Katana directive reference/)
    })

    test('Search Docs opens a page', async () => {
      await vscode.commands.executeCommand('workbench.action.closeAllEditors')
      await vscode.commands.executeCommand('golara.searchDocs', 'route model binding')
      await new Promise((r) => setTimeout(r, 800))
      await vscode.commands.executeCommand('workbench.action.acceptSelectedQuickOpenItem')
      await until('a docs preview', () => vscode.window.tabGroups.all.flatMap((g) => g.tabs).some((t) => /^Preview .*\.md/.test(t.label)))
    })

    test('the Routes view lists the app\'s routes with their lines', async () => {
      const { routesView } = await vscode.extensions.getExtension('samehelhawary.golara').activate()
      await routesView.refresh()
      const routes = await until('routes', () => routesView.routes(app), 120000)
      const edit = routes.find((r) => r.name === 'profile.edit')
      assert.ok(edit, JSON.stringify(routes.map((r) => r.name)))
      assert.ok(vscode.Uri.parse(edit.file).fsPath.endsWith(path.join('routes', 'web.go')), edit.file)
      assert.match(fs.readFileSync(vscode.Uri.parse(edit.file).fsPath, 'utf8').split(/\r?\n/)[edit.line - 1], /profile\.edit/)
      assert.ok(routes.some((r) => r.name === 'login'))
    })

    test('Open Generated Go opens the template\'s zz file', async () => {
      await open('resources/views/dashboard.katana.html')
      await vscode.commands.executeCommand('golara.openGeneratedGo')
      await until('zz_dashboard.katana.go', () => vscode.window.activeTextEditor?.document.fileName.endsWith('zz_dashboard.katana.go'))
    })

    test('saving a template regenerates its Go', async () => {
      const zz = path.join(views, 'zz_dashboard.katana.go')
      const before = fs.statSync(zz).mtimeMs
      const { doc, editor } = await open('resources/views/dashboard.katana.html')
      const original = doc.getText()
      await editor.edit((e) => e.insert(doc.lineAt(doc.lineCount - 1).range.end, '\n{{-- checked by the extension --}}'))
      await doc.save()
      try {
        await until('zz_dashboard.katana.go to be regenerated', () => fs.statSync(zz).mtimeMs > before, 120000)
      } finally {
        await editor.edit((e) => e.replace(new vscode.Range(0, 0, doc.lineCount, 0), original))
        await doc.save()
      }
    })

    test('Migrate runs the app\'s migrations', async () => {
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
    })

    test('Serve runs the app; its pages answer; Stop stops it', async () => {
      const { serveState } = await vscode.extensions.getExtension('samehelhawary.golara').activate()
      await vscode.commands.executeCommand('golara.serve')
      const s = await until('the server', () => serveState().url && serveState(), 240000)
      assert.equal(s.url, 'http://127.0.0.1:18123')
      const home = await until('the home page', () => get(s.url + '/').catch(() => false), 60000)
      assert.equal(home.status, 200)
      const login = await get(s.url + '/login')
      assert.equal(login.status, 200)
      assert.match(login.body, /name="email"/)
      await vscode.commands.executeCommand('golara.stopServe')
      await until('serve to stop', () => !serveState().running)
      await until('the port to close', () => get(s.url).then(() => false, () => true))
    })
  })
}

exports.run = function () {
  const mocha = new Mocha({ ui: 'tdd', color: false, timeout: 60000 })
  mocha.suite.emit('pre-require', global, 'suite', mocha)
  tests()
  return new Promise((resolve, reject) => mocha.run((failures) => (failures ? reject(new Error(`${failures} failed`)) : resolve())))
}
