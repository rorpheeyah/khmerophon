#!/usr/bin/env python3
"""Every input and output of every ONNX graph in a folder, as Markdown, read from the graphs themselves.

    tools/model/.venv-export/bin/python tools/model/model_io.py models/akkhara-mini-kv/onnx
    tools/model/.venv-export/bin/python tools/model/model_io.py models/akkhara-mini/onnx

Used for docs/model-io.md (never written by hand). Needs the `onnx` package (export venv).
For a graph with an If node at the top (the merged decoder): which graph inputs each branch reads.
"""
import hashlib
import os
import sys

import onnx


def sha256(path: str) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for block in iter(lambda: f.read(1 << 20), b""):
            h.update(block)
    return h.hexdigest()


def dtype(t: onnx.TypeProto) -> str:
    return onnx.TensorProto.DataType.Name(t.tensor_type.elem_type).lower()


def shape(t: onnx.TypeProto) -> str:
    dims = [d.dim_param or str(d.dim_value) for d in t.tensor_type.shape.dim]
    return "[" + ", ".join(dims) + "]"


def reads(graph: onnx.GraphProto, names: set[str]) -> set[str]:
    """Graph inputs (by name) that a (sub)graph reads, including nested subgraphs."""
    out: set[str] = set()
    for node in graph.node:
        out.update(i for i in node.input if i in names)
        for attr in node.attribute:
            if attr.type == onnx.AttributeProto.GRAPH:
                out |= reads(attr.g, names)
    return out


def describe(path: str) -> list[str]:
    m = onnx.load(path, load_external_data=False)
    g = m.graph
    ops = sorted({n.op_type for n in g.node})
    o = [f"### `{os.path.basename(path)}`", "",
         f"{os.path.getsize(path)} bytes · sha256 `{sha256(path)[:16]}` · opset "
         f"{', '.join(str(x.version) for x in m.opset_import if x.domain in ('', 'ai.onnx'))} · producer "
         f"`{f'{m.producer_name} {m.producer_version}'.strip()}`" + f" · {len(g.node)} top-level nodes", "",
         "| Input | dtype | shape |", "|---|---|---|"]
    o += [f"| `{v.name}` | {dtype(v.type)} | {shape(v.type)} |" for v in g.input]
    o += ["", "| Output | dtype | shape |", "|---|---|---|"]
    o += [f"| `{v.name}` | {dtype(v.type)} | {shape(v.type)} |" for v in g.output]
    if ops == ["If"]:
        names = {v.name for v in g.input}
        node = g.node[0]
        o += ["", f"One `If` node on `{node.input[0]}`; graph inputs each branch reads:", "",
              "| Branch | Reads | Does not read |", "|---|---|---|"]
        for attr in node.attribute:
            used = reads(attr.g, names)
            unused = sorted(names - used - {node.input[0]})
            o.append(f"| `{attr.name}` ({len(attr.g.node)} nodes) | {', '.join(f'`{u}`' for u in sorted(used))} | "
                     f"{', '.join(f'`{u}`' for u in unused) or '-'} |")
    return o


def main() -> int:
    if len(sys.argv) != 2:
        print(__doc__, file=sys.stderr)
        return 2
    folder = sys.argv[1]
    files = sorted(f for f in os.listdir(folder) if f.endswith(".onnx"))
    out = []
    for f in files:
        out += describe(os.path.join(folder, f)) + [""]
    print("\n".join(out).rstrip())
    return 0


if __name__ == "__main__":
    sys.exit(main())
