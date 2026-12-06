const path = require('node:path');
const vscode = require('vscode');
const { LanguageClient } = require('vscode-languageclient/node');

const clients = [];

async function activate(context) {
    const configured = vscode.workspace.getConfiguration('pulsar').get('serverPath');
    if (configured && !path.isAbsolute(configured)) {
        throw new Error('pulsar.serverPath must be an absolute executable path.');
    }
    const bundled = name => context.asAbsolutePath(path.join('bin', name));
    const documentSelector = [
        { language: 'vita', scheme: 'file' },
        { language: 'vita', scheme: 'untitled' },
    ];
    const sources = vscode.workspace.createFileSystemWatcher('**/*.vita');
    context.subscriptions.push(sources);
    clients.push(
        new LanguageClient('pulsar', 'Pulsar Syntax', {
            command: configured || bundled('pulsar'), args: ['lsp'],
        }, { documentSelector, diagnosticCollectionName: 'pulsar' }),
        new LanguageClient('pulsar-semantic', 'Pulsar', {
            command: bundled('pulsar-lsp'),
        }, { documentSelector, diagnosticCollectionName: 'pulsar-semantic', synchronize: { fileEvents: sources } }),
    );
    const started = await Promise.allSettled(clients.map(client => client.start()));
    const failure = started.find(result => result.status === 'rejected');
    if (failure) {
        await deactivate();
        throw failure.reason;
    }
}

async function deactivate() {
    await Promise.all(clients.splice(0).map(client => client.dispose()));
}

module.exports = { activate, deactivate };
