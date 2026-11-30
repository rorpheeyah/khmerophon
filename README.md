# Khmerophon

Type Khmer the way you chat: Sing Khmer → ខ្មែរ. An Android keyboard with an on-device AI model. Nothing you type leaves your phone.

> **Status:** in development. Forked from [Akkhara Keyboard](https://github.com/MuyleangIng/akkhara-keyboard) by Ing Muyleang (Apache-2.0). The original README is kept in `docs/UPSTREAM_README.md`.

## What's in this repo

```
android/                  the keyboard app (Kotlin), from Akkhara 0.11.1
scripts/get_model.sh      downloads the akkhara-mini model used by the build
brand/icons/              Khmerophon icon set, store graphics, and the generator
CLAUDE.md                 rules and map for Claude Code
START_PROMPT.md           first message to paste into Claude Code
docs/SPEC.md              agreed build spec
docs/PLAN.md              phases 0-4 + v1.1 with accept criteria
docs/BENCHMARKS.md        speed and accuracy log
docs/ATTRIBUTION.md       licences and credits
docs/eval/                test sentences (fill these in before phase 1)
.claude/agents/           model-export, android-ime, web-ui, release, reviewer
.claude/skills/           /phase, /bench, /release-check
```

## Start building

1. Fill `docs/eval/real_chat.tsv` with ~100 real Sing Khmer sentences and the Khmer you expect.
2. Open Claude Code in this folder and paste `START_PROMPT.md`.
3. Answer the open decisions, then it runs `/phase 0` (rebrand), `/phase 1` (speed), and so on.

## Build by hand

Java 17 and Android SDK 35.

```
bash scripts/get_model.sh
cd android && ./gradlew assembleDebug
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

## Credits and licence

App code: Apache-2.0, originally by Ing Muyleang (see `LICENSE`, `NOTICE`). Model: [akkhara-mini](https://huggingface.co/muyleanging/Akkhara-Mini-Khmer-ONNX), Apache-2.0. Built-in dictionary: Wiktionary, CC BY-SA 4.0. Details in `docs/ATTRIBUTION.md`.
