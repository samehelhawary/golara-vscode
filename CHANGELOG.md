# Changelog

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
