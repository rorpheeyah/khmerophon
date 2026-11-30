#!/usr/bin/env bash
# Download the AKKHARA-MINI ONNX model (int8, ~18.5 MB) that the Android build packs into the app.
# The model is open on Hugging Face: no account or login needed.
#
#   bash scripts/get_model.sh
#
# Result: models/akkhara-mini/onnx/{encoder.int8.onnx, decoder.int8.onnx, tokenizer.json, abbreviations.tsv}
# (android/app/build.gradle.kts copies them into the app's assets before every build)
#
# The model is pinned to one Hugging Face commit (never `main`), so every build, eval and CI run
# uses exactly the same files. Every file is checked against its SHA-256 after download.
# To move to a newer model: change HF_SHA, update the checksums below, and re-run the baseline
# (docs/BENCHMARKS.md). The CI model cache key (.github/workflows/eval.yml and pages.yml) is read from
# the HF_SHA line below, so keep it in the form HF_SHA="<40 hex>"; no workflow edit is needed.
set -euo pipefail
cd "$(dirname "$0")/.."

HF_REPO="muyleanging/Akkhara-Mini-Khmer-ONNX"
HF_SHA="0670120da6f63c4dcf8a3a1b77aa1dde93b980bc"

out="models/akkhara-mini/onnx"
base="https://huggingface.co/$HF_REPO/resolve/$HF_SHA/onnx"

# file  sha256   (of the files at HF_SHA)
checksums="
encoder.int8.onnx 085f618b8059c6cb4311bd66becf7febea1ed90fcc2faca4aa64fde7650b44b4
decoder.int8.onnx 5fcf75c450f5333cd37acf0a23623eee813561a89e89ea3ea3ee631da4edcd36
tokenizer.json da53503df6597fca5363f0d6912cd50675d55021669ffaf7ca5378a324d37d71
abbreviations.tsv 6e00e1f60762cf3c3e2598929453a79fafd23674a94e71aec5eb29d0b792369a
"

sha256() {
  if command -v sha256sum >/dev/null 2>&1; then sha256sum "$1" | cut -d' ' -f1
  else shasum -a 256 "$1" | cut -d' ' -f1; fi
}

mkdir -p "$out"
progress="-sS"; [ -t 2 ] && progress="--progress-bar"
echo "$checksums" | while read -r f want; do
  [ -z "$f" ] && continue
  if [ -f "$out/$f" ] && [ "$(sha256 "$out/$f")" = "$want" ]; then
    echo "ok (cached)  $f"
    continue
  fi
  curl -fL --retry 3 $progress -o "$out/$f.part" "$base/$f"
  got="$(sha256 "$out/$f.part")"
  if [ "$got" != "$want" ]; then
    echo "SHA-256 mismatch for $f: got $got, want $want" >&2
    rm -f "$out/$f.part"
    exit 1
  fi
  mv "$out/$f.part" "$out/$f"
  echo "ok           $f"
done
ls -la "$out"
echo "Model ready ($HF_REPO @ ${HF_SHA:0:7}). Android: cd android && ./gradlew assembleDebug"
