# Vita (Pulsar) for Visual Studio Code

Open a `.vita` file to highlight Vita syntax, see syntax and compiler diagnostics in Problems and browse declarations in Outline. Hover over a variable or parameter to see its type, or over a function to see its signature and documentation. Press **F12** or **Ctrl+Click** a name to open its declaration. This also works for functions imported from other files and from bundled standard-library planets. On a type mismatch or an unknown name, Problems shows the compiler diagnostic from `vitac`. Editing an open imported module refreshes the analysis of its callers. Unsaved documents work too. Use **Change Language Mode → Vita** for a new untitled buffer.

Hover over the module name in `#bytes;` or `#stdlib::{math, bytes};` for its source path, module documentation and public names. F12 or Ctrl+Click opens the resolved file. On a compiler-provided module such as `stdlib::octets`, the same action opens its registration in the compiler source.

On Linux, press **Ctrl+/** to toggle `//` on the current line or all selected lines. The physical slash key next to the right Shift key works with both English and Thai layouts.

The Linux x64 VSIX includes both Pulsar (syntax and Outline) and Pulsar’s compiler-backed semantic service, `pulsar-lsp` (types and names). To use another Pulsar build, set `pulsar.serverPath` to its absolute path in User Settings and reload the window. In Remote SSH, configure the path on the remote host.

## Build from source

From the Pulsar repository root, build the server with `venus build --release`. Keep the Vita compiler checkout at `../vita` and build the semantic service from the Pulsar root with `cargo build --locked --release -p pulsar-lsp`, or set `PULSAR_LSP` to an existing native release executable built for the same target. The package includes the matching standard-library sources from the sibling checkout or the planets directory supplied through `VITA_STDLIB`. Set `VITA_SOURCE` if the matching compiler checkout used for navigation sources lives elsewhere. In `editors/vscode`, run `npm ci` and `npm run package` with Node.js, npm and the `vsce` CLI on PATH. The package script writes the installable VSIX under the repository's `build/` directory.

To test the packaged artifact in an isolated VS Code profile, run `sh test/run.sh` in the extension directory. On a headless Linux machine, use `xvfb-run -a sh test/run.sh`. The test opens a Vita file, loads the grammar, requests symbols and edits a buffer without saving it.
