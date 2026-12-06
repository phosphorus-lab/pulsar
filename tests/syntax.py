"""Exercise the native CLI, including its byte ranges and recovery protocol."""
import os
from pathlib import Path
import subprocess
import tempfile
import unittest

BINARY = Path(os.environ.get("PULSAR", "build/debug/pulsar")).resolve()


class SyntaxTests(unittest.TestCase):
    def run_on(self, source, mode, *extra, status=0):
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp, "input.vita")
            path.write_text(source, encoding="utf-8")
            result = subprocess.run(
                [BINARY, mode, path, *map(str, extra)], text=True,
                capture_output=True, timeout=10,
            )
        self.assertEqual(result.returncode, status, (result.stdout[-500:], result.stderr[-500:]))
        return result.stdout.splitlines(), result.stderr.splitlines()

    def test_range_operators_are_single_tokens(self):
        source = "a[1..=2]; a[0..1];"
        lines, _ = self.run_on(source, "tree")
        tokens = [source[start:end] for kind, start, end in self.spans(lines) if kind == "token.symbol"]
        self.assertIn("..=", tokens)
        self.assertIn("..", tokens)

    def spans(self, lines):
        return [(kind, int(a), int(b)) for kind, a, b in (line.split() for line in lines)]

    def check_lossless(self, source, status=0):
        lines, errors = self.run_on(source, "tree", status=status)
        raw = source.encode()
        cursor = depth = 0
        for kind, start, end in self.spans(lines):
            if kind.startswith("token."):
                self.assertEqual(start, cursor)
                self.assertGreater(end, start)
                raw[start:end].decode()
                cursor = end
            elif start == end:
                depth += -1 if kind == "end" else 1
                self.assertGreaterEqual(depth, 0)
        self.assertEqual((cursor, depth), (len(raw), 0))
        return lines, errors

    def test_lossless_tokens(self):
        src = '''#stdlib::{io, file};
@fn read<T>(s: T) {
    // ไทย 🌕 braces inside trivia } (
    $x = "ก\\"ข"; $y = '🍏'; $z = 12_3.4e-2f32; s.items[0..2];
    s.read(x);
}'''
        src = src.replace("    //", "\u2003//")
        lines, _ = self.check_lossless(src)
        raw = src.encode()
        tokens = [raw[a:b].decode() for k, a, b in self.spans(lines) if k.startswith("token.")]
        for token in ["::", "12_3.4e-2f32", "..", "'🍏'"]:
            self.assertIn(token, tokens)
        kinds = [line.split()[0] for line in lines]
        for kind in ["parameters", "call", "index"]:
            self.assertIn(kind, kinds)

    def test_variadic_mapping_and_multi_match_tokens(self):
        src = """fn log(xs: str... => { String(m) | Character(m) => str::format("{}", m) }) {
            (1 & 3, true) => { 1 | 2, true => 1, _, _ => 0 };
        }"""
        lines, _ = self.check_lossless(src)
        tokens = [src[a:b] for kind, a, b in self.spans(lines) if kind.startswith("token.")]
        self.assertIn("...", tokens)
        self.assertIn("&", tokens)
        self.assertIn("|", tokens)

    def test_class_signatures(self):
        src = "class Animal { fn speak(); fn age() -> i32 { 7 } }"
        tree, _ = self.check_lossless(src)
        self.assertEqual([src[a:b] for k, a, b in self.spans(tree) if k == "method"],
                         ["speak", "age"])
        for mode in ["tree", "check"]:
            for source, code in [("class C { fn f; }", "expected-parameters"),
                                 ("fn f();", "expected-body")]:
                with self.subTest(mode=mode, source=source):
                    _, errors = self.run_on(source, mode, status=1)
                    self.assertTrue(any(e.endswith("error." + code) for e in errors))

    def test_block_comments(self):
        hidden = "/* 🌙\n /* fn fake(){ */ } */"
        source = f'class Real {{ fn{hidden}name(); }} fn f() {{ f/**/("/*"); }}'
        lines, _ = self.check_lossless(source)
        raw = source.encode()
        spans = self.spans(lines)
        self.assertEqual([raw[a:b].decode() for k, a, b in spans if k == "token.comment"],
                         [hidden, "/**/"])
        self.assertIn("call", [k for k, _, _ in spans])
        symbols, _ = self.run_on(source, "symbols")
        self.assertEqual([s.split()[1] for s in symbols], ["Real", "name", "f"])
        for mode in ["tree", "check"]:
            _, errors = self.run_on("/* /****/ 🌙", mode, status=1)
            self.assertTrue(any(":0..2 error.unclosed-comment" in e for e in errors))

    def test_outline(self):
        source = "struct Box<T>{value:T}\nenum E { A }\nimpl Box<T>{@fn get(){.value}}"
        lines, _ = self.run_on(source, "symbols")
        self.assertEqual([line.split()[:2] for line in lines],
                         [["struct", "Box"], ["enum", "E"], ["impl", "Box"], ["function", "get"]])

    def test_recovery(self):
        src = 'fn broken() { counter.add(\nfn okay() {}'
        _, errors = self.check_lossless(src, status=1)
        start = src.index("fn okay")
        self.assertTrue(any(f":{start}..{start} error.expected-)" in err for err in errors))
        lines, _ = self.run_on(src, "symbols", status=1)
        self.assertEqual([line.split()[1] for line in lines], ["broken", "okay"])
        self.check_lossless("fn bad(){ f([x) } fn okay(){}", status=1)

    def test_lexical_errors(self):
        for src, code in [('"" ☄', 'character'), ("'กข'", "character-length"),
                          ('"a\\q"', "escape"), ('"open\nfn ok(){}', "unclosed-literal")]:
            with self.subTest(src=src):
                _, errors = self.check_lossless(src, status=1)
                self.assertTrue(any(e.endswith("error." + code) for e in errors))

    def test_nesting_limit_and_empty(self):
        self.check_lossless("")
        src = "fn f(){" + "(" * 5000 + "x" + ")" * 5000 + "} fn ok(){}"
        _, errs = self.check_lossless(src, status=1)
        self.assertEqual(sum(e.endswith("error.nesting-limit") for e in errs), 1)

    def test_resume_at_item_boundary(self):
        src = "#stdlib::{file, io};\n// one\nfn a(){ f([1, 2]); }\nfn b() {}"
        offset = 0
        tokens = []
        for _ in range(3):
            lines, _ = self.run_on(src, "item", offset)
            events = self.spans(lines)
            tokens.extend(e for e in events if e[0].startswith("token."))
            self.assertGreater(events[-1][2], offset)
            offset = events[-1][2]
        self.assertEqual(offset, len(src))
        full, _ = self.run_on(src, "tree")
        self.assertEqual(tokens, [e for e in self.spans(full) if e[0].startswith("token.")])
        empty, _ = self.run_on(src, "item", offset)
        self.assertEqual(self.spans(empty), [("item", offset, offset), ("end", offset, offset)])
        for at in [1, 7]:
            _, errs = self.run_on("ก", "item", at, status=1)
            self.assertTrue(errs[0].endswith("error.invalid-offset"))

    def test_symbols_from_last_item_survive_an_edit(self):
        src = "fn a(){1}\nfn b(){2}"
        for body in ["long_name(1 + 2)", "x.y[3]", '"ภาษาไทย"']:
            edited = src.replace("1", body)
            lines, _ = self.run_on(edited, "item", 0)
            boundary = self.spans(lines)[-1][2]
            self.assertEqual(edited.encode()[boundary:], b"\nfn b(){2}")

    def test_item_ignores_unrelated_unfinished_body(self):
        src = "fn okay(){return (2)} fn later(){broken("
        lines, _ = self.run_on(src, "item", 0)
        self.assertTrue(any(line.startswith("parens ") for line in lines))
        self.assertFalse(any(line.startswith("call ") for line in lines))
        self.run_on(src, "check", status=1)

    def test_diagnostics_agree_across_modes(self):
        samples = ["fn f(){ a[1) }", "struct {} enum E { A }", "fn bad(){ x( fn next(){}",
                   "fn f(){ x.impl(); }", "fn e(){ /* */ }", "fn f(){ fnord + structural }"]
        for src in samples:
            with self.subTest(src=src):
                with tempfile.TemporaryDirectory() as directory:
                    path = Path(directory, "sample.vita")
                    path.write_text(src)
                    outcomes = []
                    for mode in ["check", "symbols", "tree"]:
                        r = subprocess.run([BINARY, mode, path], capture_output=True, timeout=5)
                        outcomes.append((r.returncode, r.stderr))
                    self.assertEqual(outcomes[0], outcomes[1])
                    self.assertEqual(outcomes[0], outcomes[2])

    def test_usage(self):
        self.run_on("", "other", status=2)
        self.run_on("", "item", "x", status=2)


if __name__ == "__main__":
    unittest.main()
