const assert = require('node:assert/strict');
const vscode = require('vscode');

async function until(check, description) {
    const deadline = Date.now() + 15000;
    do {
        const value = await check();
        if (value) return value;
        await new Promise(resolve => setTimeout(resolve, 50));
    } while (Date.now() < deadline);
    throw new Error('Timed out waiting for ' + description);
}

async function run() {
    const root = vscode.workspace.workspaceFolders[0].uri;
    const doc = await vscode.workspace.openTextDocument(vscode.Uri.joinPath(root, 'example.vita'));
    assert.equal(doc.languageId, 'vita');
    const tokenizer = await vscode.commands.executeCommand('_workbench.colorizeTextMateTokens', doc.uri);
    assert.ok(tokenizer && tokenizer.tokenizeTime >= 0);
    const editor = await vscode.window.showTextDocument(doc);
    const diagnostics = () => vscode.languages.getDiagnostics(doc.uri).filter(d => d.source === 'pulsar');
    const names = async (uri) => {
        const symbols = await vscode.commands.executeCommand('vscode.executeDocumentSymbolProvider', uri);
        return (symbols || []).map(s => s.name);
    };
    await until(() => diagnostics().some(d => d.code === 'error.expected-)'), 'Pulsar diagnostics');
    assert.equal(vscode.extensions.getExtension('phosphorus-lab.vita-pulsar').isActive, true);
    await until(async () => (await names(doc.uri)).includes('broken'), 'Outline on incomplete file');
    const last = doc.lineAt(doc.lineCount - 1).range.end;
    assert.ok(await editor.edit(edit => edit.replace(new vscode.Range(0, 0, last.line, last.character), '// 🌒\nfn edited(){}')));
    assert.ok(doc.isDirty);
    await until(() => diagnostics().length === 0, 'diagnostics clearing on unsaved edit');
    await until(async () => (await names(doc.uri)).includes('edited'), 'updated Outline');
    const untitled = await vscode.workspace.openTextDocument({ language: 'vita', content: 'fn scratch(){}' });
    await vscode.window.showTextDocument(untitled);
    await until(async () => (await names(untitled.uri)).includes('scratch'), 'untitled buffer');
    await vscode.workspace.fs.writeFile(vscode.Uri.joinPath(root, 'passed'), Buffer.from('ok'));
    console.log('Verified .vita detection, diagnostics, unsaved edits, Outline and untitled buffers.');
}
module.exports = { run };
