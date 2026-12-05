# Vita (Pulsar) for Visual Studio Code

Open a `.vita` file to highlight Vita syntax, see structural diagnostics in Problems and browse declarations in Outline. Unsaved documents work too. Use **Change Language Mode → Vita** for a new untitled buffer.

The Linux x64 VSIX includes the native Pulsar language server. To use another build, set `pulsar.serverPath` to its absolute path in User Settings and reload the window. In Remote SSH, configure the path on the remote host.

## Build from source

From the Pulsar repository root, build the server with `venus build --release`. In `editors/vscode`, run `npm ci` and `npm run package` with Node.js, npm and the `vsce` CLI on PATH. The package script writes the installable VSIX under the repository's `build/` directory.

To test the packaged artifact in an isolated VS Code profile, run `sh test/run.sh` in the extension directory. On a headless Linux machine, use `xvfb-run -a sh test/run.sh`. The test opens a Vita file, loads the grammar, requests symbols and edits a buffer without saving it.
