// golara dock: recognising its compose file, the app port and the
// services golara dock ps prints.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isDockCompose, dockAppPort, serviceNames } from '../src/parse.ts'

const dockCompose = `# The Docker development environment of portal, written by
# "golara dock:install". "golara dock up -d" starts it and "golara dock"
# lists the other commands. \${NAME} values come from .env.
services:
  app:
    build:
      context: ./docker/dev
`

test('a compose file written by golara dock:install is golara dock', () => {
  assert.equal(isDockCompose(dockCompose), true)
  // The header comment edited away: the app still builds ./docker/dev.
  assert.equal(isDockCompose('services:\n  app:\n    build:\n      context: ./docker/dev\n'), true)
})

test('another compose file is not golara dock', () => {
  assert.equal(isDockCompose('services:\n  web:\n    image: nginx\n'), false)
  assert.equal(isDockCompose('services:\n  app:\n    build:\n      context: ./docker/dev-tools\n'), false)
  assert.equal(isDockCompose(''), false)
})

test('the app port is APP_PORT from .env, else 8000', () => {
  assert.equal(dockAppPort('APP_NAME=Portal\nAPP_PORT=8001\n'), 8001)
  assert.equal(dockAppPort('APP_PORT="8081"\r\n'), 8081)
  assert.equal(dockAppPort('APP_URL=http://localhost:9000\n'), 8000)
  assert.equal(dockAppPort('# APP_PORT=8001\n'), 8000)
  assert.equal(dockAppPort('APP_PORT=70000\n'), 8000)
  assert.equal(dockAppPort(''), 8000)
})

test('golara dock ps --services: one name a line', () => {
  assert.deepEqual(serviceNames('app\r\nmailpit\nmysql\n\n'), ['app', 'mailpit', 'mysql'])
  assert.deepEqual(serviceNames(''), [])
})
