"""Black-box JSON-RPC sessions against the shipped native binary."""
import io
import json
import os
from pathlib import Path
import subprocess
import unittest

BINARY = Path(os.environ.get("PULSAR", "build/debug/pulsar")).resolve()


def msg(method, params=None, ident=None):
    obj = {"jsonrpc": "2.0", "method": method}
    if params is not None:
        obj["params"] = params
    if ident is not None:
        obj["id"] = ident
    return obj


def session(*requests, code=0, ascii_wire=False):
    chunks = []
    for request in requests:
        raw = request if isinstance(request, bytes) else json.dumps(request, ensure_ascii=ascii_wire).encode()
        chunks.extend([f"content-length: {len(raw)}\r\nContent-Type: application/vscode-jsonrpc; charset=utf-8\r\n\r\n".encode(), raw])
    p = subprocess.run([BINARY, "lsp"], input=b"".join(chunks), capture_output=True, timeout=20)
    if p.returncode != code:
        raise AssertionError((p.returncode, p.stderr))
    buf = io.BytesIO(p.stdout)
    replies = []
    while header := buf.readline():
        name, value = header.strip().split(b":", 1)
        assert name == b"Content-Length" and buf.readline() == b"\r\n"
        data = buf.read(int(value))
        assert len(data) == int(value)
        replies.append(json.loads(data))
    return replies


INIT = msg("initialize", {"capabilities": {}}, 0)
END = (msg("shutdown", ident=8), msg("exit"))
URI = "untitled:พระจันทร์🌕"
OTHER = "file:///else.vita"


def opened(uri, text):
    return msg("textDocument/didOpen", {"textDocument": {"uri": uri, "version": 1, "text": text, "languageId": "vita"}})


def changed(version, changes):
    return msg("textDocument/didChange", {"textDocument": {"uri": URI, "version": version}, "contentChanges": changes})


def symbols(uri, ident):
    return msg("textDocument/documentSymbol", {"textDocument": {"uri": uri}}, ident)


class LspTests(unittest.TestCase):
    def test_class_signatures(self):
        source = "class Animal { fn speak(); }\n@class Living { fn speak(); }"
        replies = session(INIT, opened(URI, source), symbols(URI, 1),
                          changed(2, [{"text": "class Animal { fn speak() }"}]), *END)
        self.assertEqual(replies[1]["params"]["diagnostics"], [])
        self.assertEqual([(s["name"], s["kind"]) for s in replies[2]["result"]],
                         [("Animal", 5), ("speak", 6), ("Living", 5), ("speak", 6)])
        self.assertEqual([d["code"] for d in replies[3]["params"]["diagnostics"]],
                         ["error.expected-semicolon"])

    def test_live_documents(self):
        source = '"ก🌕" ; fn hello(){ counter.add('
        for ascii_wire in [True, False]:
            with self.subTest(ascii_wire=ascii_wire):
                replies = session(INIT, opened(URI, source), opened(OTHER, 'fn other(){}'),
                                  symbols(URI, 'ชื่อ'), changed(3, [{"text":"old"}, {"text":"// 🌘\r\nfn edited(){}"}]),
                                  changed(2, [{"text":"stale"}]), changed(4, [{"range":{}, "text":"wrong"}]),
                                  symbols(URI, 4), symbols(OTHER, 5),
                                  msg("textDocument/didClose", {"textDocument":{"uri":URI}}),
                                  symbols(URI, 6), *END, ascii_wire=ascii_wire)
                init, err, _, first, clean, edited, other, closed, gone, shutdown = replies
                caps = init["result"]["capabilities"]
                self.assertEqual(caps["positionEncoding"], "utf-16")
                self.assertEqual(caps["textDocumentSync"]["change"], 1)
                diagnostic = err["params"]["diagnostics"][0]
                end = len(source.encode("utf-16-le")) // 2
                self.assertEqual(diagnostic["range"]["start"], {"line":0, "character":end})
                self.assertEqual(err["params"]["version"], 1)
                self.assertEqual(first["id"], 'ชื่อ')
                sym = first["result"][0]
                self.assertEqual((sym["name"], sym["location"]["uri"]), ("hello", URI))
                self.assertEqual(sym["location"]["range"]["start"]["character"], len(source.split("hello")[0].encode("utf-16-le")) // 2)
                self.assertEqual(clean["params"], {"uri":URI, "version":3, "diagnostics":[]})
                self.assertEqual(edited["result"][0]["name"], "edited")
                self.assertEqual(edited["result"][0]["location"]["range"]["start"], {"line":1,"character":3})
                self.assertEqual(other["result"][0]["name"], "other")
                self.assertEqual(closed["params"], {"uri":URI, "diagnostics":[]})
                self.assertEqual(gone["result"], [])
                self.assertIsNone(shutdown["result"])

    def test_protocol_errors_and_recovery(self):
        replies = session(b'{"bad":}', b'{"bad":"\\ud800"}', b'[]',
                          symbols(URI, 1), INIT, msg("some/unknown", ident=2),
                          msg("textDocument/documentSymbol", {}, 3), *END)
        self.assertEqual([r['error']['code'] for r in replies if 'error' in r],
                         [-32700, -32700, -32600, -32002, -32601, -32602])
        session(INIT, msg("exit"), code=1)

    def test_empty_document_and_larger_outline(self):
        many = ''.join(f'fn name{i}(){{}}\n' for i in range(500))
        replies = session(INIT, opened(URI, ''), changed(2, [{"text": many}]), symbols(URI, 3), *END)
        self.assertEqual(replies[1]["params"]["diagnostics"], [])
        self.assertEqual([s["name"] for s in replies[3]["result"]], [f"name{i}" for i in range(500)])
        self.assertEqual(replies[3]["result"][-1]["location"]["range"]["start"]["line"], 499)

    def test_broken_framing(self):
        for raw in [b"Content-Length: 12\r\n\r\n{}", b"Content-Length: 0\r\nContent-Length: 0\r\n\r\n",
                    b"Content-Length: 1\r\n\r\n"+'ก'.encode()]:
            p = subprocess.run([BINARY, "lsp"], input=raw, capture_output=True, timeout=5)
            self.assertEqual(p.returncode, 1, p.stderr)


if __name__ == "__main__":
    unittest.main()
