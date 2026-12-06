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

async function replaceBuffer(editor, text) {
    const end = editor.document.lineAt(editor.document.lineCount - 1).range.end;
    assert.ok(await editor.edit(edit => edit.replace(new vscode.Range(new vscode.Position(0, 0), end), text)));
}

function compilerDiagnostics(document) {
    return vscode.languages.getDiagnostics(document.uri).filter(d => d.source === 'pulsar' && d.code === undefined);
}

async function hoveredType(document, text) {
    const offset = document.getText().lastIndexOf(text);
    assert.notEqual(offset, -1);
    const results = await vscode.commands.executeCommand(
        'vscode.executeHoverProvider', document.uri, document.positionAt(offset));
    return (results || []).flatMap(result => result.contents).map(c => c.value || c).join(' ');
}

async function verifyModuleImports() {
    const bundled = vscode.extensions.getExtension('phosphorus-lab.vita-pulsar').extensionUri;
    const bytesDir = vscode.Uri.joinPath(bundled, 'share/vita/stdlib/bytes/src');
    const buffer = await vscode.workspace.openTextDocument(vscode.Uri.joinPath(bytesDir, 'buffer.vita'));
    await vscode.window.showTextDocument(buffer);
    await until(async () => {
        const details = (await hoveredType(buffer, 'bytes;')).replaceAll('&nbsp;', ' ');
        return details.includes('```vita\n#bytes;\n```') && details.includes('\n---\n') && details.includes('Immutable views') &&
            details.includes('Types: Bytes, Split') && details.includes('bytes.vita');
    }, 'module documentation and public types');
    for (const [word, file, declaration] of [
        ['bytes', vscode.Uri.joinPath(bytesDir, 'bytes.vita'), ''],
        ['octets', vscode.Uri.joinPath(bundled, 'share/vita/compiler/src/redesign_prepare/modules.rs'), 'octets'],
        ['storage', vscode.Uri.joinPath(bundled, 'share/vita/compiler/src/redesign_prepare/modules.rs'), 'storage'],
    ]) {
        const position = buffer.positionAt(buffer.getText().indexOf(word + ';'));
        const links = await vscode.commands.executeCommand('vscode.executeDefinitionProvider', buffer.uri, position);
        const link = links.find(item => (item.targetUri || item.uri).toString() === file.toString());
        assert.ok(link, 'definition of ' + word);
        const target = await vscode.workspace.openTextDocument(file);
        assert.equal(target.getText(link.targetSelectionRange || link.range), declaration);
    }
    for (const [call, relative, token] of [
        ['octets::write', 'src/interpreter/octets.rs', 'Write'],
        ['octets::zero', 'src/interpreter/octets.rs', 'Zero'],
        ['storage::copy', 'src/interpreter/storage.rs', 'Copy'],
        ['Result::Ok', 'src/redesign/enums.rs', 'Ok'],
        ['Result::Err', 'src/redesign/enums.rs', 'Err'],
    ]) {
        const offset = buffer.getText().indexOf(call);
        assert.notEqual(offset, -1);
        const position = buffer.positionAt(offset + call.lastIndexOf('::') + 2);
        const links = await vscode.commands.executeCommand('vscode.executeDefinitionProvider', buffer.uri, position);
        const file = vscode.Uri.joinPath(bundled, 'share/vita/compiler', relative);
        const link = links.find(item => (item.targetUri || item.uri).toString() === file.toString());
        assert.ok(link, 'packaged definition of ' + call);
        const target = await vscode.workspace.openTextDocument(file);
        assert.equal(target.getText(link.targetSelectionRange || link.range), token);
    }
}

async function run() {
    await verifyModuleImports();
    const root = vscode.workspace.workspaceFolders[0].uri;
    const doc = await vscode.workspace.openTextDocument(vscode.Uri.joinPath(root, 'example.vita'));
    assert.equal(doc.languageId, 'vita');
    const tokenizer = await vscode.commands.executeCommand('_workbench.colorizeTextMateTokens', doc.uri);
    assert.ok(tokenizer && tokenizer.tokenizeTime >= 0);
    const editor = await vscode.window.showTextDocument(doc);
    const diagnostics = () => vscode.languages.getDiagnostics(doc.uri).filter(d => d.source === 'pulsar' && d.code !== undefined);
    const names = async (uri) => {
        const symbols = await vscode.commands.executeCommand('vscode.executeDocumentSymbolProvider', uri);
        return (symbols || []).map(s => s.name);
    };
    await until(() => diagnostics().some(d => d.code === 'error.expected-)'), 'Pulsar diagnostics');
    assert.equal(vscode.extensions.getExtension('phosphorus-lab.vita-pulsar').isActive, true);
    await until(async () => (await names(doc.uri)).includes('broken'), 'Outline on incomplete file');
    const lines = '    first();\n    second();';
    await replaceBuffer(editor, lines);
    for (const endLine of [0, 1]) {
        editor.selection = new vscode.Selection(0, 4, endLine, endLine ? 13 : 4);
        await vscode.commands.executeCommand('editor.action.commentLine');
        const expected = endLine ? '    // first();\n    // second();' : '    // first();\n    second();';
        assert.equal(doc.getText(), expected);
        await vscode.commands.executeCommand('editor.action.commentLine');
        assert.equal(doc.getText(), lines);
    }
    await replaceBuffer(editor, '// 🌒\nfn edited(){}');
    assert.ok(doc.isDirty);
    await until(() => diagnostics().length === 0, 'diagnostics clearing on unsaved edit');
    await until(async () => (await names(doc.uri)).includes('edited'), 'updated Outline');
    await replaceBuffer(editor, '$score: i32 = false;');
    await until(() => compilerDiagnostics(doc).some(d => d.message.includes('expected i32')), 'compiler type mismatch');
    await replaceBuffer(editor, '/* 🌙\n /* nested */ fn ignored() {} */\nclass Animal { fn speak() { print(1); } }\nclass Living { fn speak(); }\nstruct Dog { age:i32 }\nimpl Dog { fn speak() { print(2); } }\nimpl Dog: Living { fn speak() {} }\nimpl Dog: Animal {}\n$dog = Dog { age=1 }; dog.speak(); Animal::dog.speak();');
    await until(async () => {
        const outline = await names(doc.uri);
        return !outline.includes('ignored') && outline.includes('Animal') && outline.includes('Living') &&
            outline.filter(name => name === 'speak').length === 4;
    }, 'class and method Outline');
    await until(() => vscode.languages.getDiagnostics(doc.uri).length === 0, 'clean class declarations');
    await replaceBuffer(editor, 'print(missingName);');
    await until(() => compilerDiagnostics(doc).some(d => d.message.includes('missingName')), 'unresolved binding');
    await replaceBuffer(editor, '$score = 12i64; print(score);');
    await until(() => compilerDiagnostics(doc).length === 0, 'compiler diagnostic clearing');
    await until(async () => (await hoveredType(doc, 'score')).includes('i64'), 'inferred local type');
    await replaceBuffer(editor, '$score = i32::parse("95").unwrap(); print(score);');
    await until(async () => (await hoveredType(doc, 'score')).includes('i32'), 'unwrapped Result payload type');
    assert.deepEqual(compilerDiagnostics(doc), []);
    await replaceBuffer(editor, '#stdlib::{string, collections};\n$xs: [i32; 3] = [0; 3]; $words = "echo hello".split(" "); $list = collections::List::new(words); $empty = list.is_empty(); print(empty);');
    await until(async () => (await hoveredType(doc, 'empty')).includes('bool'), 'array repeat and imported class method');
    assert.deepEqual(vscode.languages.getDiagnostics(doc.uri), []);
    await replaceBuffer(editor, '$lowered = "Vita".lower(); $uppered = lowered.upper(); print(uppered);');
    await until(async () => (await hoveredType(doc, 'uppered')).includes('str'), 'built-in string casing');
    assert.deepEqual(vscode.languages.getDiagnostics(doc.uri), []);
    await replaceBuffer(editor, '$text = "Aก🙂B"; $name = text[1..text.char_count()]; $letter = name[0]; print(name); print(letter);');
    await until(async () => (await hoveredType(doc, 'name')).includes('str'), 'bracket string slice');
    await until(async () => (await hoveredType(doc, 'letter')).includes('char'), 'string character index');
    assert.deepEqual(vscode.languages.getDiagnostics(doc.uri), []);
    await replaceBuffer(editor, '$txt = "Aก🙂"; * ch: txt { print(ch); }');
    await until(async () => (await hoveredType(doc, 'ch')).includes('char'), 'string iteration binding');
    assert.deepEqual(vscode.languages.getDiagnostics(doc.uri), []);
    await replaceBuffer(editor, '$s = "Aก🙂B"[1..=2]; $a = [1, 2, 3][1..=2]; print(a[1]); print(s);');
    await until(async () => (await hoveredType(doc, 's')).includes('str'), 'inclusive string and array slices');
    assert.deepEqual(vscode.languages.getDiagnostics(doc.uri), []);
    const helpers = vscode.Uri.joinPath(root, 'planets', 'helpers', 'lib.vita');
    const definition = async (word, expectedUri, expectedName) => {
        const offset = doc.getText().lastIndexOf(word);
        assert.notEqual(offset, -1);
        await until(async () => {
            const results = await vscode.commands.executeCommand('vscode.executeDefinitionProvider',
                doc.uri, doc.positionAt(offset));
            for (const result of results || []) {
                const uri = result.targetUri || result.uri;
                if (uri.toString() !== expectedUri.toString()) continue;
                const target = await vscode.workspace.openTextDocument(uri);
                const range = result.targetSelectionRange || result.range;
                if (target.getText(range) === expectedName) return true;
            }
            return false;
        }, 'definition of ' + word);
    };
    const sibling = vscode.Uri.joinPath(root, 'search.vita');
    await vscode.workspace.fs.writeFile(sibling, Buffer.from('fn find() { 1 }'));
    await replaceBuffer(editor, '#search; print(search::find());');
    await until(() => compilerDiagnostics(doc).some(d => d.message.includes("no public function `find`")), 'private sibling function');
    await vscode.workspace.fs.writeFile(sibling, Buffer.from('@fn find() { 1 }'));
    await until(() => compilerDiagnostics(doc).length === 0, 'updated export in unopened sibling');
    await replaceBuffer(editor, '#stdlib::bytes; fn count() -> Result<usize, str> { Ok(bytes::Bytes::new().len()) } $n = count() => { Ok(value) => value, Err(_) => 0usize };');
    await until(async () => (await hoveredType(doc, 'n = count')).includes('usize'), 'bundled bytes and Result shorthand');
    assert.deepEqual(compilerDiagnostics(doc), []);
    await replaceBuffer(editor, '$score = 122; $label = str::format("Hello {}", score + 1); print(label);');
    await until(async () => (await hoveredType(doc, 'label')).includes('str'), 'format expression result type');
    await definition('score', doc.uri, 'score');
    assert.deepEqual(compilerDiagnostics(doc), []);
    await replaceBuffer(editor, 'fn words(xs: str... => { Integer(m) => str::format("{}", m) }) { xs.len() }\n$wordCount = words(1, 2); print((wordCount, 3 & 1) => { 1 | 2, 1 => true, _, _ => false });');
    await until(async () => (await hoveredType(doc, 'wordCount')).includes('usize'), 'mapped variadic and multi-subject match');
    assert.deepEqual(compilerDiagnostics(doc), []);
    await replaceBuffer(editor, '#stdlib::thread;\nfn accumulate(base: i64, xs: i64... => { i64(v) => { base += v; base } }) { base }\nfn worker(xs: i64... => { i64(v) => accumulate(1i64, v) }) -> i64 { xs[0] }\n$jobs = thread::parallel(worker, 2, 3); $firstJob = jobs[0]; print(firstJob);');
    await until(async () => (await hoveredType(doc, 'firstJob')).includes('i64'), 'mapped thread worker and writable prefix parameter');
    assert.deepEqual(compilerDiagnostics(doc), []);
    await replaceBuffer(editor, '$width = 2usize; $row: [i32; width] = [1, 2]; print(row.len());');
    await definition('width', doc.uri, 'width');
    assert.deepEqual(compilerDiagnostics(doc), []);
    await replaceBuffer(editor, '#helpers;\n$score = 12; print(helpers::add(score, 2));');
    await until(async () => {
        const hover = await hoveredType(doc, 'add');
        return hover.includes('```vita\n') && hover.includes('i32') && hover.includes('Adds') && hover.includes('delta');
    }, 'imported function documentation');
    await definition('score', doc.uri, 'score');
    await definition('add', helpers, 'add');
    await replaceBuffer(editor, '#stdlib::math;\nprint(math::gcd(6u64, 4u64));');
    const bundled = vscode.extensions.getExtension('phosphorus-lab.vita-pulsar').extensionUri;
    await definition('gcd', vscode.Uri.joinPath(bundled, 'share/vita/stdlib/math/src/lib.vita'), 'gcd');
    const untitled = await vscode.workspace.openTextDocument({ language: 'vita', content: 'fn scratch(){}' });
    const scratchEditor = await vscode.window.showTextDocument(untitled);
    await until(async () => (await names(untitled.uri)).includes('scratch'), 'untitled buffer');
    await replaceBuffer(scratchEditor, '$flag: i32 = true;');
    await until(() => compilerDiagnostics(untitled).some(d => d.message.includes('expected i32')), 'untitled compiler check');
    const mem = await vscode.workspace.openTextDocument(vscode.Uri.joinPath(root, 'planets/mem/src/lib.vita'));
    const memEditor = await vscode.window.showTextDocument(mem);
    const memSource = mem.getText();
    await replaceBuffer(memEditor, memSource + '\nfn typo() { missing_name }');
    await until(() => compilerDiagnostics(mem).some(d => d.message.includes('missing_name')), 'checkout planet resolves its private import');
    await replaceBuffer(memEditor, memSource);
    await until(() => compilerDiagnostics(mem).length === 0, 'clean checkout planet diagnostics');
    const bootstrap = await vscode.workspace.openTextDocument(
        vscode.Uri.joinPath(root, 'runtime', 'bootstrap', 'host_services.vita'));
    const runtimeEditor = await vscode.window.showTextDocument(bootstrap);
    const original = bootstrap.getText();
    await until(async () => (await hoveredType(bootstrap, 'count')).includes('i64'), 'inferred entropy_read result');
    assert.deepEqual(compilerDiagnostics(bootstrap), []);
    await replaceBuffer(runtimeEditor, original.replace('entropy_read', 'entropy_typo'));
    await until(() => compilerDiagnostics(bootstrap).some(d => d.message.includes('entropy_typo')), 'invalid bootstrap call');
    await replaceBuffer(runtimeEditor, original);
    await until(() => compilerDiagnostics(bootstrap).length === 0, 'bootstrap diagnostic clearing');
    await vscode.workspace.fs.writeFile(vscode.Uri.joinPath(root, 'passed'), Buffer.from('ok'));
    console.log('Verified .vita detection, diagnostics, unsaved edits, Outline, compiler diagnostics, inferred types and untitled buffers.');
}
module.exports.run = async () => {
    try {
        await run();
    } catch (error) {
        const root = vscode.workspace.workspaceFolders[0].uri;
        const seen = vscode.languages.getDiagnostics().flatMap(([uri, ds]) =>
            ds.map(d => ({ uri: uri.toString(), source: d.source, message: d.message })));
        const details = error.stack + '\n' + JSON.stringify(seen);
        await vscode.workspace.fs.writeFile(vscode.Uri.joinPath(root, 'failure'), Buffer.from(details));
        throw error;
    }
};
