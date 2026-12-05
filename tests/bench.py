"""Measure whole-file and single-item CLI latency, including launch and file I/O."""
import argparse
from pathlib import Path
import statistics
import subprocess
import tempfile
import time

parser = argparse.ArgumentParser()
parser.add_argument("binary", type=Path, nargs="?", default=Path("build/release/pulsar"))
parser.add_argument("--items", type=int, default=16384)
args = parser.parse_args()
if args.items < 1:
    parser.error("--items must be positive")
binary = args.binary.resolve()
with tempfile.TemporaryDirectory() as directory:
    path = Path(directory, "bench.vita")
    with path.open("wb") as out:
        for i in range(args.items):
            last = out.tell()
            out.write(f"fn sum_{i}(a: i32, b: i32) -> i32 {{ a + b }}\n".encode())
    for mode, cmd in [("check", ["check", path]), ("one item", ["item", path, str(last)])]:
        times = []
        for _ in range(6):
            start = time.perf_counter()
            subprocess.run([binary, *cmd], check=True, stdout=subprocess.DEVNULL)
            times.append(time.perf_counter() - start)
        ms = statistics.median(times[1:]) * 1000
        print(f"{mode}: {ms:.2f} ms ({args.items} functions, {path.stat().st_size:,} bytes)")
