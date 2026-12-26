# Golara for VS Code

Editor support for [Golara](https://github.com/samehelhawary/golara-framework), the Go web framework modelled on Laravel.

## Katana templates

Files named `*.katana.html` open as **Katana**:

- `{{ idea.Title }}` and `{!! html !!}` are highlighted as Go, inside text and inside attributes.
- `{{-- comments --}}` are comments; `Ctrl+/` writes one.
- `@if(…)`, `@foreach(ideas as idea)`, `@can("update", idea)` and every other directive of Golara's compiler are recognised, with their arguments as Go. An e-mail address such as `joe@else.com` stays text, as it does for the compiler.
- `@{{ … }}` and `@@name` stay literal; `@verbatim` blocks are left alone; `@go … @endgo` is Go.
- Component tags such as `<x-idea.card :idea="idea" :$user />`: bound attributes are Go, while `:class` on other tags stays Alpine's JavaScript.
- Directive blocks fold, and Emmet works as in HTML.

## Snippets

| Prefix | Writes |
|---|---|
| `@if`, `@ifelse`, `@unless`, `@isset` | a conditional block |
| `@foreach`, `@forelse`, `@for`, `@while`, `@switch` | a loop or switch |
| `@auth`, `@guest`, `@can`, `@error` | an auth, policy or validation block |
| `@csrf`, `@method`, `kform` | a form with its CSRF field |
| `@props` | a component's typed props |
| `x-`, `x-/`, `x-slot`, `klayout` | a component, a slot, a page in a layout |
| `@section`, `@push`, `@verbatim`, `{{`, `{!!`, `{{--` | the rest |

## The language server

With a `golara` that has the `lsp` command (set `golara.path`, or put it on `PATH`), Katana files also get:

- **Errors while you type**, from Golara's own compiler: an unclosed `@if(`, a stray `@endforeach`, an unknown `<x-component>`, a wrong prop. Every template of the app is checked with the unsaved buffers, so a broken component shows on the page that uses it too.
- **Completion** of directives after `@`, components after `<x-`, a component's props inside its tag, and view names in `view("…")`, `@include("…")` and `@extends("…")`.
- **Hover** on a directive (what it does, an example, what closes it) and on a component tag (its file and its props, with types and defaults).

`Golara: Restart Language Server` restarts it; `golara.languageServer.enable` turns it off.

## Coming next

Go to definition for views, components and routes; Golara commands, a Routes view and `serve --watch`; the docs in the editor.

## Development

```sh
npm install
npm run sync      # rebuild the grammar from `golara lsp --directives`
npm test          # grammar tests with VS Code's own HTML and Go grammars
npm run test:e2e  # the extension in VS Code, talking to golara lsp
npm run package   # golara-0.1.0.vsix
```

`npm run sync` and the tests use `$GOLARA`, else `.dev/golara(.exe)`, else `golara` on `PATH`.
