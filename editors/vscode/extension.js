const path = require('node:path');
const vscode = require('vscode');
const { LanguageClient } = require('vscode-languageclient/node');

let client;

async function activate(context) {
    const configured = vscode.workspace.getConfiguration('pulsar').get('serverPath');
    if (configured && !path.isAbsolute(configured)) {
        throw new Error('pulsar.serverPath must be an absolute executable path.');
    }
    const command = configured || context.asAbsolutePath(path.join('bin', 'pulsar'));
    client = new LanguageClient('pulsar', 'Pulsar', { command, args: ['lsp'] }, {
        documentSelector: [
            { language: 'vita', scheme: 'file' },
            { language: 'vita', scheme: 'untitled' },
        ],
    });
    await client.start();
}

async function deactivate() {
    if (client) await client.dispose();
}

module.exports = { activate, deactivate };
