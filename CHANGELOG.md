# Changelog

## 0.2.2 — 2026-12-31

- When `routes/web.go` (or another file under `routes/`) changes on disk without a save in the editor, after a git checkout, a script or another editor, the Golara Routes view now lists the new lines of its routes. Before, it kept the old ones until you clicked its refresh button.
- The language server is told about changed Go files and `go.mod`, so it lists the routes again and forgets types that may be out of date. With Golara v1.7.35 or later, go to definition of a route name also follows such a change; before, it went to the line the route had before, until the language server restarted.

## 0.2.1 — 2026-12-28

- The Golara Routes view lists the routes as soon as the workspace is trusted. Before, it kept saying "Trust the workspace to list routes." until you clicked its refresh button.

## 0.2.0 — 2026-12-28

- golara dock: for an application whose `compose.yaml` was written by `golara dock:install`, Migrate, Fresh Migrate and Run App Command… run `golara dock app …`, the test task runs `golara dock test`, Serve (watch) runs `golara dock up -d` and Stop Serving `golara dock stop`, with the dock's address (`APP_PORT` in `.env`) in the status bar. Gen on save is left to the container's watcher while it runs, so a save no longer rebuilds the application twice. Before, the application's commands ran on this machine, where `DB_HOST=mysql` does not resolve.
- The `golara.dock` setting: `auto` (default) or `off`.
- Application commands and the golara dock tasks run as shell tasks, so the terminal shows the command as typed (`golara dock app migrate`) instead of the program's full path, which has the user's name in it.
- Containers already running are found again when the workspace is trusted after VS Code started.
- Generate… → models, di and rules run in each package that needs them (the folders with a `//golara:model` struct, a `//golara:inject`, `bind`, `singleton` or `scoped` mark, or `validate`/`each` tags), as `golara gen models ./app/models`. Before, they ran at the application root and failed with "no Go files in .".

## 0.1.0 — 2026-12-27

The first release. The language server needs Golara v1.7.32 or later.

- The Katana language for `*.katana.html`: HTML with `{{ }}` and `{!! !!}` echoes as Go, `{{-- --}}` comments, `@directives` with Go arguments, `@verbatim`, `@go … @endgo`, and `<x-…>` component tags with bound `:attr="…"` attributes.
- The directive list comes from Golara's own compiler (`golara lsp --directives`), 127 directives.
- Snippets for the common directives, forms, components, slots and layouts.
- With `golara lsp`: the compiler's errors while you type, completion of directives, components, props and view names, and hover on directives and components.
- Go to definition of views, components and routes (from templates and Go), route-name completion, and Golara: Open Generated Go. Routes are read from route:list in trusted workspaces only.
- Golara: Make… (every make: command with its options), Generate…, Migrate, Fresh Migrate, Run App Command…; Serve (watch) with its URL in the status bar; the Golara Routes view; gen views on save; golara tasks.
- Typed completion in the Go code of a template: the fields and methods of a value, the members of a package, and the names in scope.
- Golara: Search Docs, with the pages of the framework version in go.mod in the Markdown preview, and "Read the docs" on the hover of every directive, to its entry in the directive reference.
- Comment toggling, bracket matching and folding of directive blocks; Emmet in Katana files.
