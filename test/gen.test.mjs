// golara gen: the marker that says which packages models, di and rules run in.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { genMarker } from '../src/parse.ts'

test('models: a struct marked //golara:model', () => {
  const m = genMarker('models')
  assert.ok(m.test('package models\n\n//golara:model uuid4\ntype Thread struct {}\n'))
  assert.ok(!m.test('package models\n// see golara:model docs\n'))
})

test('di: inject, bind, singleton and scoped', () => {
  const m = genMarker('di')
  for (const k of ['inject', 'bind', 'singleton', 'scoped']) assert.ok(m.test(`//golara:${k}\nfunc New() {}`), k)
  assert.ok(!m.test('//golara:model\n'))
})

test('rules: validate or each struct tags', () => {
  const m = genMarker('rules')
  assert.ok(m.test('type R struct {\n\tTitle string `form:"title" validate:"required|max:60"`\n}'))
  assert.ok(m.test('type R struct {\n\tTags []int `each:"exists:tags,id"`\n}'))
  assert.ok(!m.test('type R struct {\n\tTitle string `json:"title"`\n}'))
})

test('views, events, policies and schemas find their own folder', () => {
  for (const w of ['views', 'events', 'policies', 'schemas']) assert.equal(genMarker(w), undefined)
})
