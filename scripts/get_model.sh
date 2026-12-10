#!/usr/bin/env bash
# Download the AKKHARA-MINI ONNX model (int8, ~18.5 MB) that the Android build packs into the app.
# The model is open on Hugging Face: no account or login needed.
#
#   bash scripts/get_model.sh
#   KHM_MODEL_SOURCE=mirror bash scripts/get_model.sh     # only from the backup copy (to test it)
#   KHM_MODEL_SOURCE=original bash scripts/get_model.sh   # only from the original, no fallback
#
# Result: models/akkhara-mini/onnx/{encoder.int8.onnx, decoder.int8.onnx, tokenizer.json, abbreviations.tsv}
# (android/app/build.gradle.kts copies them into the app's assets before every build)
#
# The model is pinned to one Hugging Face commit (never `main`), so every build, eval and CI run
# uses exactly the same files. Every file is checked against its SHA-256 after download.
# Fallback (owner, 2026-12-07): a file that cannot be downloaded from the original, or fails its check, is taken
# from the owner's backup copy instead: the same files at the same paths, byte for byte, also pinned to one commit
# (MIRROR_*; tools/model/mirror/README.md). The SHA-256 check is the same, so the result is identical either way.
# To move to a newer model: change HF_SHA, update the checksums below, make a new backup copy
# (tools/model/mirror.py) and update MIRROR_SHA, and re-run the baseline (docs/BENCHMARKS.md). The CI model cache
# key (.github/workflows/eval.yml and pages.yml) is read from the HF_SHA line below, so keep it in the form
# HF_SHA="<40 hex>"; no workflow edit is needed.
set -euo pipefail
cd "$(dirname "$0")/.."

HF_REPO="muyleanging/Akkhara-Mini-Khmer-ONNX"
HF_SHA="0670120da6f63c4dcf8a3a1b77aa1dde93b980bc"
# backup copy of that commit (akkhara-mini by Ing Muyleang, Apache-2.0, unchanged; `tools/model/mirror.py verify`)
MIRROR_REPO="sasaosawa/Akkhara-Mini-Khmer-ONNX-mirror"
MIRROR_SHA="5021a45fc40e709a5e3c6192203b513f3bdadc1d"

out="models/akkhara-mini/onnx"
base="https://huggingface.co/$HF_REPO/resolve/$HF_SHA/onnx"
mirror_base="https://huggingface.co/$MIRROR_REPO/resolve/$MIRROR_SHA/onnx"
case "${KHM_MODEL_SOURCE:-auto}" in
  auto) sources="$base $mirror_base" ;;
  original) sources="$base" ;;
  mirror) sources="$mirror_base" ;;
  *) echo "KHM_MODEL_SOURCE must be auto, original or mirror" >&2; exit 2 ;;
esac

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

warn() {  # to stderr, and as a GitHub Actions warning in CI so a fallback is visible in the run summary
  echo "$1" >&2
  if [ -n "${GITHUB_ACTIONS:-}" ]; then echo "::warning title=get_model.sh::$1"; fi
}

fetch() {  # fetch FILE SHA256: from the first source that gives exactly these bytes
  # (called as `fetch ... || exit`, where set -e is off: every step's result is checked by hand)
  local f="$1" want="$2" src got
  for src in $sources; do
    if curl -fL --retry 3 --connect-timeout 20 --proto =https --proto-redir =https --max-redirs 5 $progress \
         -o "$out/$f.part" "$src/$f"; then
      got="$(sha256 "$out/$f.part")" || got=""
      if [ "$got" = "$want" ]; then
        mv -f "$out/$f.part" "$out/$f" || { rm -f "$out/$f.part"; return 1; }
        if [ "$src" = "$base" ]; then echo "ok           $f"; else echo "ok (backup)  $f   from $MIRROR_REPO"; fi
        return 0
      fi
      warn "SHA-256 mismatch for $src/$f: got $got, want $want"
    else
      warn "download failed: $src/$f"
    fi
    rm -f "$out/$f.part"
  done
  return 1
}

mkdir -p "$out"
progress="-sS"; [ -t 2 ] && progress="--progress-bar"
echo "$checksums" | while read -r f want; do
  [ -z "$f" ] && continue
  if [ -f "$out/$f" ] && [ "$(sha256 "$out/$f")" = "$want" ]; then
    echo "ok (cached)  $f"
    continue
  fi
  fetch "$f" "$want" || { echo "could not get $f with the pinned SHA-256 from: $sources" >&2; exit 1; }
done
ls -la "$out"
echo "Model ready ($HF_REPO @ ${HF_SHA:0:7}). Android: cd android && ./gradlew assembleDebug"
