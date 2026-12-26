# Changelog

## 0.1.0 (unreleased)

- The Katana language for `*.katana.html`: HTML with `{{ }}` and `{!! !!}` echoes as Go, `{{-- --}}` comments, `@directives` with Go arguments, `@verbatim`, `@go … @endgo`, and `<x-…>` component tags with bound `:attr="…"` attributes.
- The directive list comes from Golara's own compiler (`golara lsp --directives`), 127 directives.
- Snippets for the common directives, forms, components, slots and layouts.
- With `golara lsp`: the compiler's errors while you type, completion of directives, components, props and view names, and hover on directives and components.
- Go to definition of views, components and routes (from templates and Go), route-name completion, and Golara: Open Generated Go. Routes are read from route:list in trusted workspaces only.
- Comment toggling, bracket matching and folding of directive blocks; Emmet in Katana files.
