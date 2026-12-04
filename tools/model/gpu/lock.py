#!/usr/bin/env python3
"""Write tools/model/gpu/requirements-gpu.txt: the training packages for a rented Linux GPU, pinned with hashes.

    tools/model/.venv-export/bin/python tools/model/gpu/lock.py      # needs network to pypi.org (metadata only)

Same versions as tools/model/requirements-export.txt (the Mac's pins), but only what train.py needs (torch,
transformers, safetensors, numpy and their dependencies; no ONNX packages: export runs on the Mac), plus the
CUDA wheels that torch's Linux x86_64 build pins exactly (nvidia-*-cu12, triton). The closure is read from
each release's PyPI metadata (requires_dist) and evaluated for Linux x86_64 with CPython 3.12 and 3.13; a
dependency with no pin stops the script. Hashes: every wheel of that release that can install on Linux
x86_64 (manylinux) for CPython 3.12 / 3.13 (cp312, cp313, abi3, py3-none-any). pip then installs with
--require-hashes --only-binary :all:, so nothing is built from source and a changed wheel is refused.
"""
import json
import os
import re
import sys
import urllib.request

from packaging.markers import Marker
from packaging.requirements import Requirement
from packaging.utils import canonicalize_name

HERE = os.path.dirname(os.path.abspath(__file__))
MAC_PINS = os.path.join(os.path.dirname(HERE), "requirements-export.txt")
OUT = os.path.join(HERE, "requirements-gpu.txt")
TOP = ("torch", "transformers", "safetensors", "numpy")
PYTHONS = ("3.12", "3.13")


def env(py: str) -> dict:
    return {"python_version": py, "python_full_version": py + ".0", "sys_platform": "linux",
            "platform_system": "Linux", "platform_machine": "x86_64", "os_name": "posix",
            "implementation_name": "cpython", "platform_python_implementation": "CPython", "extra": ""}


def mac_pins() -> dict[str, str]:
    text = open(MAC_PINS, encoding="utf-8").read().replace("\\\n", " ")
    pins = {}
    for line in text.splitlines():
        line = line.split("#", 1)[0].strip()
        if not line or line.startswith("-"):
            continue
        spec = line.split(";", 1)[0].split("--hash", 1)[0].strip()
        name, _, ver = spec.partition("==")
        if canonicalize_name(name) == "torch":
            ver = ver.split("+", 1)[0]  # 2.9.1+cpu on Linux: the CUDA build is plain 2.9.1 on PyPI
        pins[canonicalize_name(name)] = ver.strip()
    return pins


def pypi(name: str, version: str) -> dict:
    url = f"https://pypi.org/pypi/{name}/{version}/json"
    req = urllib.request.Request(url, headers={"User-Agent": "khmerophon-lock"})
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.load(r)


WHEEL_OK = re.compile(r"-(cp312-cp312|cp313-cp313|cp3\d+-abi3|py3-none|py2\.py3-none)-"
                      r"(manylinux[^-]*x86_64[^-]*|any)\.whl$")


def main() -> int:
    pins = mac_pins()
    todo, seen, out = list(TOP), set(), {}
    while todo:
        name = canonicalize_name(todo.pop())
        if name in seen:
            continue
        seen.add(name)
        if name not in pins:
            raise SystemExit(f"lock.py: {name} has no pin (add it to the Mac pins or to torch's)")
        d = pypi(name, pins[name])
        wheels = [u for u in d["urls"] if u["packagetype"] == "bdist_wheel" and WHEEL_OK.search(u["filename"])]
        if not wheels:
            raise SystemExit(f"lock.py: {name}=={pins[name]} has no Linux x86_64 wheel for CPython 3.12/3.13")
        out[name] = (d["info"]["name"], pins[name], sorted(u["digests"]["sha256"] for u in wheels),
                     sorted(u["filename"] for u in wheels))
        for r in d["info"]["requires_dist"] or []:
            req = Requirement(r)
            if req.marker and not any(req.marker.evaluate(env(py)) for py in PYTHONS):
                continue
            dep = canonicalize_name(req.name)
            if name == "torch" and str(req.specifier).startswith("=="):
                pins.setdefault(dep, str(req.specifier)[2:])  # torch pins its CUDA wheels exactly
            todo.append(dep)
    lines = [
        "# tools/model/gpu (v2 training on a rented Linux GPU): written by tools/model/gpu/lock.py, do not edit by hand.",
        "# Linux x86_64, CPython 3.12 or 3.13, torch's CUDA 12.8 build from PyPI (needs an NVIDIA driver >= 570 for",
        "# full CUDA 12.8 support; pod_setup.sh checks the GPU before anything else). Same versions as",
        "# tools/model/requirements-export.txt; only what train.py needs. Install: pip --require-hashes --only-binary :all:",
    ]
    for key in sorted(out, key=str.lower):
        name, ver, hashes, files = out[key]
        lines.append(f"{name}=={ver} \\")
        lines += [f"    --hash=sha256:{h} \\" for h in hashes[:-1]]
        lines.append(f"    --hash=sha256:{hashes[-1]}")
    with open(OUT, "w", encoding="utf-8") as f:
        f.write("\n".join(lines) + "\n")
    print(f"wrote {os.path.relpath(OUT)}: {len(out)} packages", file=sys.stderr)
    for key in sorted(out, key=str.lower):
        print(f"  {out[key][0]}=={out[key][1]}  ({len(out[key][2])} wheel(s))", file=sys.stderr)
    return 0


if __name__ == "__main__":
    sys.exit(main())
