# Pulsar

Pulsar provides editor support for Vita. Its syntax reader is written in Vita and its semantic language server calls the Vita compiler from Rust. Its first release finds declarations and parses nested syntax even while a file is being edited. The reusable parser lives in the `syntax` planet. The CLI and the language server use the same syntax planet.

## Run

With Venus on PATH and a Vita compiler available to Venus, run these commands at the repository root.

```sh
venus build --release
build/release/pulsar symbols src/main.vita
build/release/pulsar check src/main.vita
build/release/pulsar tree src/main.vita
build/release/pulsar item src/main.vita 0
```

- `symbols` prints functions, methods, classes, structs, enums and impl targets with their UTF-8 byte ranges.
- `check` reports lexical errors, unmatched delimiters and incomplete declaration headers. Use `vitac check` for the full language grammar and type checking.
- `tree` streams token ranges, declaration names, group starts and matching ends. Tokens include whitespace and comments. Concatenating their slices reproduces the input exactly.
- `item` reads a single top-level item from a known start offset, including any leading trivia. Its final `end` offset can be used to resume. When extending this to a document cache, an edit that merges items can require reparsing subsequent items until their boundaries agree.

Diagnostics go to stderr. Exit status is 0 on success, 1 for syntax diagnostics and 2 for invalid CLI arguments or a missing input file.

## Editor integration

Run `pulsar lsp` as a stdio language server. The server publishes structural diagnostics for open buffers and answers `textDocument/documentSymbol` from the most recent analysis. Unsaved files and edits are supported. Closing a document clears its diagnostics and cached symbols.

Pulsar advertises full-document synchronization and UTF-16 positions. It analyzes each accepted document version once. Multiple symbol requests reuse the stored result. The language server runs entirely in Vita. Building it requires a `vitac` with per-function lowering depth accounting.

### Semantic language server

The Rust crate in `crates/lsp` builds `pulsar-lsp`. It uses the compiler library from the [Vita checkout](https://github.com/phosphorus-lab/vita) at `../vita`. Keep the two checkouts side by side. From the Pulsar root, run:

```sh
cargo build --locked --release -p pulsar-lsp
cargo test --locked -p pulsar-lsp
```

Start `pulsar lsp --semantic` over stdio (install `pulsar-lsp` beside `pulsar` or on PATH), or run `target/release/pulsar-lsp` directly to get compiler diagnostics, hover and Go to Definition. Open files and their unsaved imports are checked together. A generic expression with conflicting types across specializations has no single hover type.

### Visual Studio Code

Install the Linux x64 VSIX with **Extensions → … → Install from VSIX…**. Open a `.vita` file to see syntax highlighting, Problems and Outline. Hover over variables and functions to see types, signatures and declaration comments. F12 opens the declaration, including functions imported from another file. The VSIX bundles Pulsar and the semantic language server (`pulsar-lsp`), which reports type and name errors in Problems. See the [extension README](editors/vscode/README.md) for packaging and configuration.

### Neovim

For Neovim 0.11 or newer, put the Pulsar checkout on the runtime path and enable the supplied configuration. For example, with both release binaries built in the checkout:

```lua
local pulsar = vim.fn.expand("~/src/pulsar") -- path to your checkout
vim.opt.runtimepath:prepend(pulsar)
vim.filetype.add({ extension = { vita = "vita" } })
vim.lsp.config("pulsar", { cmd = { pulsar .. "/build/release/pulsar", "lsp" } })
vim.lsp.enable("pulsar")
vim.lsp.config("pulsar_semantic", { cmd = { pulsar .. "/target/release/pulsar-lsp" }, filetypes = { "vita" } })
vim.lsp.enable("pulsar_semantic")
```

Open a `.vita` buffer and run `:lua vim.lsp.buf.document_symbol()` to browse declarations.

## Parser

`syntax::parse(source, from, one_item, detailed, emit)` returns the exclusive byte offset reached. The callback receives `(kind: str, from: usize, to: usize)`. Pass zero and `one_item = false` for a whole document. A single-item caller must know the top-level start, for example from an earlier scan. UTF-8 offsets are distinct from LSP positions.

The lexer reads source bytes directly. The parser streams events without building a token vector or copying identifier text. In outline mode it skips plain identifiers and trivia in batches. In detailed mode, a declaration event with a nonempty range identifies the name and a zero-width event opens the body. A caller can retain the ranges it needs. Recursion is bounded to 128 nested groups. Overflow produces a diagnostic and switches to an iterative scan.

The Vita syntax reader provides structural syntax and declaration lookup. The separate compiler-backed server supplies semantic name resolution and type information. Both servers currently use full-document synchronization.

## Verify

```sh
venus build
python3 tests/syntax.py
python3 tests/lsp.py
nvim --headless -u NONE -l tests/editor.lua
venus build --release
PULSAR=build/release/pulsar python3 tests/syntax.py
PULSAR=build/release/pulsar python3 tests/lsp.py
python3 tests/bench.py
```

The benchmark generates 16,384 functions, warms up once and reports the median of five native CLI invocations. It measures a whole-file outline check and a detailed read of the final function from its known offset. Both timings include process startup and file I/O.
