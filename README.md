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

With `golara` v1.7.32 or later on `PATH` (`go install github.com/samehelhawary/golara-framework/cmd/golara@latest`), or set in `golara.path`, Katana files also get:

- **Errors while you type**, from Golara's own compiler: an unclosed `@if(`, a stray `@endforeach`, an unknown `<x-component>`, a wrong prop. Every template of the app is checked with the unsaved buffers, so a broken component shows on the page that uses it too.
- **Completion** of directives after `@`, components after `<x-`, a component's props inside its tag, view names in `view("…")`, `@include("…")` and `@extends("…")`, and route names in `route("…")`.
- **Typed completion in the Go code** of a template: `{{ idea.` lists the fields and methods of `*models.Idea`, `models.` the members of the package, and an empty word the props, loop variables, `@use` imports, the views package's own functions and the view helpers. It works in echoes, directive arguments and bound attributes, from the types the compiler generates.
- **Hover** on a directive (what it does, an example, what closes it, and a link to its docs) and on a component tag (its file and its props, with types and defaults).
- **Go to definition** of a view name, in templates and in Go (`c.View(200, "ideas.show", …)`), of a component tag, and of a route name (`route("ideas.show")`, `.Route("home")`), which opens the line that registered the route.
- **Golara: Open Generated Go** opens the `zz_*.katana.go` file of the template. The generated code has line directives, so gopls reports its errors at the template's lines.

`Golara: Restart Language Server` restarts it; `golara.languageServer.enable` turns it off.

## Commands

From the Command Palette, under **Golara:**

- **Make…** runs any `make:` command of your `golara`, such as a model, controller, migration or test. It asks for the name and offers the command's options, then opens the files it created.
- **Generate…** runs `golara gen` for views, models, or everything.
- **Migrate**, **Fresh Migrate** and **Run App Command…** run `go run ./cmd/app` with any of the application's commands, in a terminal. Commands that drop tables ask first.

**Gen on save:** saving a template runs `golara gen views`, unless Serve is running, since it regenerates the views itself. The `golara.genViewsOnSave` setting turns it off.

**Tasks:** `golara: serve`, `golara: test` (`go test ./...`, with problems matched) and `golara: gen views`, for `tasks.json` and Run Task.

## Serve

**Golara: Serve (watch)** runs `golara serve ./cmd/app --watch` in a terminal of its own. It rebuilds on save, and the status bar shows the address once the server is up. Clicking it opens the app in the browser, and **Golara: Stop Serving** stops it. `golara.serve.port` picks the port.

## golara dock

An application in [golara dock](https://samehelhawary.github.io/golara-framework/getting-started/dock/) runs in Docker, and its `.env` names services such as `DB_HOST=mysql` that only Docker resolves. When the application's `compose.yaml` was written by `golara dock:install`:

- **Migrate**, **Fresh Migrate** and **Run App Command…** run `golara dock app …` in the app container.
- The **test** task runs `golara dock test`.
- **Serve (watch)** runs `golara dock up -d`: the app container already serves with `--watch`. The status bar shows `localhost` and `APP_PORT` from `.env`, and **Stop Serving** runs `golara dock stop`. Containers already running when VS Code opens are shown too.
- **Gen on save** is left to the container's watcher while the app container runs.

The language server, completion, the Routes view and the docs work as they do without Docker: they need only the files. `golara.dock` set to `off` runs everything on this machine.

## Routes

The **Golara Routes** view in the Explorer lists every route, grouped by its first path segment, with its method, URI, name and action. Clicking a route opens the line that registered it, and the context menu copies its name. The view refreshes when a file under `routes/` is saved. The routes come from `go run ./cmd/app route:list --json`.

## The docs in the editor

**Golara: Search Docs** lists the framework's documentation pages by section, or searches them as you type. A page opens in the Markdown preview, at the section that matched. The pages come from the Golara version your `go.mod` requires, so they match the code you're writing. The hover of a directive links to its entry in the directive reference.

## Settings

| Setting | |
|---|---|
| `golara.path` | the `golara` binary; empty: `golara` on `PATH` |
| `golara.languageServer.enable` | start `golara lsp` (default on) |
| `golara.genViewsOnSave` | run `golara gen views` when a template is saved (default on) |
| `golara.serve.port` | the port of Serve (watch); 0: the application's own |
| `golara.dock` | `auto`: use golara dock for an application that has it (default); `off`: never |

## Trust and privacy

The extension runs only your own `golara` and `go`, downloads nothing and sends no telemetry. In a workspace you haven't trusted, it doesn't run your application or build it: no Serve, tasks, app commands, route listing or typed completion. It also ignores a `golara.path` that the workspace's own settings set.

## Development

```sh
npm install
npm run sync      # rebuild the grammar from `golara lsp --directives`
npm test          # grammar tests with VS Code's own HTML and Go grammars
npm run test:e2e  # the extension in VS Code, talking to golara lsp
npm run package   # golara-0.1.0.vsix
```

`npm run sync` and the tests use `$GOLARA`, else `.dev/golara(.exe)`, else `golara` on `PATH`.
