// Runs inside VS Code with the workspace in restricted mode (run.mjs
// --untrusted): the language server works, but nothing runs the
// application or builds it, and the workspace's own golara.path is
// ignored.
const assert = require('node:assert/strict')
const path = require('node:path')
const fs = require('node:fs')
const net = require('node:net')
const Mocha = require('mocha')
const vscode = require('vscode')

const views = process.env.GOLARA_E2E_VIEWS
const app = path.dirname(path.dirname(views))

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

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

function labels(list) {
  return list.items.map((i) => (typeof i.label === 'string' ? i.label : i.label.label))
}

/** Whether something listens on 127.0.0.1:port. */
function listening(port) {
  return new Promise((resolve) => {
    const s = net.connect(port, '127.0.0.1')
    s.on('connect', () => (s.destroy(), resolve(true)))
    s.on('error', () => resolve(false))
  })
}

function tests() {
  suite('golara, untrusted', function () {
    this.timeout(120000)

    test('the workspace is not trusted, and the extension starts', async () => {
      assert.equal(vscode.workspace.isTrusted, false)
      const doc = await vscode.workspace.openTextDocument(path.join(views, 'ideas', 'index.katana.html'))
      await vscode.window.showTextDocument(doc)
      await until('the extension to activate', () => vscode.extensions.getExtension('samehelhawary.golara').isActive)
    })

    test("the workspace's golara.path is ignored, so the language server starts", async () => {
      // The workspace's settings set it; VS Code withholds it in restricted mode.
      assert.match(fs.readFileSync(path.join(app, '.vscode', 'settings.json'), 'utf8'), /not-golara/)
      assert.equal(vscode.workspace.getConfiguration('golara').inspect('path').workspaceValue, undefined)
      const file = path.join(views, 'untrusted.katana.html')
      fs.writeFileSync(file, '<p>@</p>\n')
      const opened = await vscode.workspace.openTextDocument(file)
      await vscode.window.showTextDocument(opened)
      const got = await until('directive completion', async () => {
        const list = await vscode.commands.executeCommand('vscode.executeCompletionItemProvider', opened.uri, new vscode.Position(0, 4), '@')
        const ls = labels(list)
        return ls.includes('@foreach') && ls
      }, 60000)
      assert.ok(got.includes('@if'))
    })

    test('routes are not listed: the Routes view asks for trust, route names do not complete', async () => {
      const api = vscode.extensions.getExtension('samehelhawary.golara').exports
      const items = await api.routesView.getChildren()
      const text = JSON.stringify(items)
      assert.match(text, /Trust the workspace/)
      const file = path.join(views, 'routes.katana.html')
      fs.writeFileSync(file, '<a href="{{ route("") }}">x</a>\n')
      const doc = await vscode.workspace.openTextDocument(file)
      await vscode.window.showTextDocument(doc)
      const col = doc.lineAt(0).text.indexOf('route("') + 'route("'.length
      const list = await vscode.commands.executeCommand('vscode.executeCompletionItemProvider', doc.uri, new vscode.Position(0, col), '"')
      assert.equal(labels(list).includes('profile.edit'), false)
    })

    test('typed completion does not run go list', async () => {
      const file = path.join(views, 'typed.katana.html')
      fs.writeFileSync(file, '@use("example.com/app/app/models")\n@props(idea *models.Idea)\n<h1>{{ idea.Title }}</h1>\n')
      const doc = await vscode.workspace.openTextDocument(file)
      await vscode.window.showTextDocument(doc)
      const col = doc.lineAt(2).text.indexOf('idea.') + 'idea.'.length
      await sleep(2000)
      const list = await vscode.commands.executeCommand('vscode.executeCompletionItemProvider', doc.uri, new vscode.Position(2, col), '.')
      assert.equal(labels(list).includes('Summary'), false)
    })

    test('Serve and Migrate refuse to run the application', async () => {
      await vscode.commands.executeCommand('golara.serve')
      await vscode.commands.executeCommand('golara.migrate')
      await sleep(3000)
      const api = vscode.extensions.getExtension('samehelhawary.golara').exports
      assert.equal(api.serveState().running, false)
      assert.equal(await listening(18123), false)
      assert.equal(fs.existsSync(path.join(app, 'migrate.ran')), false)
    })
  })
}

exports.run = function () {
  const mocha = new Mocha({ ui: 'tdd', color: false, timeout: 60000 })
  mocha.suite.emit('pre-require', global, 'suite', mocha)
  tests()
  return new Promise((resolve, reject) => mocha.run((failures) => (failures ? reject(new Error(`${failures} failed`)) : resolve())))
}
