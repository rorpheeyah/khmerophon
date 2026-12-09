# Khmerophon security policy (draft)

Status: **draft for the owner, 2026-12-02.** Nothing here is enforced until the owner approves section 5. Owner decisions of 2026-12-02 are folded in (emoji recents, stickers / GIFs, licences page, engine rewrite). Sections 1-3 are the policy; section 4 is a gap audit of the repo at `fec0051`; sections 5-6 wait for the owner.

GitHub shows this file as the repository's security policy (it reads `SECURITY.md` in `docs/`). The "Reporting a problem" section at the end is a placeholder until the owner picks a contact (question 1).

## 1. What "Security-by-Default" means here

| Principle | In practice |
|---|---|
| The safe choice is the default | A fresh install or first page load is already in the safest state. No setting is needed to be safe. |
| Less safe = an owner decision, visible | Anything that weakens a rule (a network call, storing text, a new data source) is an entry in `docs/PLAN.md` "Open decisions" first; if it touches a hard rule, the owner amends `CLAUDE.md` before any code. The user then sees it in the UI (a toggle that is off by default, a clear label). |
| Typed text is the crown jewel | Typed text, clipboard and model input stay in memory on the device, for the shortest time needed. Never logged, stored, sent, or shown in errors. |
| Fail closed | A failed hash check, an unexpected origin, an unknown input type: stop and show an error. Never fall back to something less safe. |
| Checked by machines, not memory | Every rule below names its check (test, CI step, or reviewer line). A rule with no check is marked "manual" and is a gap. |

## 2. Threat model

**Assets:** A1 typed text and composing state · A2 clipboard · A3 model files (weights, tokenizer, abbreviations) · A4 the build and deploy pipeline (CI, GitHub Pages, the npm / pip dependencies) · A5 the repo itself (main branch, workflows) · A6 future user secrets (API keys, tokens, if a feature ever needs one) · A7 future training data (v2).

| # | Area | Asset | Attacker / failure | Mitigation | Status today |
|---|---|---|---|---|---|
| T1 | Web playground | A1 | Our own code sends or logs typed text (bug, debug log, analytics) | CSP allows only our origin; no `console.*` in `web/src`; e2e blocks and fails on any foreign request | Done |
| T2 | Web playground | A1 | The browser sends text out (cloud spellcheck, autofill) | `spellcheck="false"`, `autocomplete="off"`, `autocorrect="off"` on the input | Done |
| T3 | Web playground | A1 | XSS: model output or a fetched file injected as HTML runs script and reads the field | `textContent` for data; `innerHTML` only with constants; CSP blocks inline script except by hash | Partly (no Trusted Types) |
| T4 | Web playground | A1 | Typed text persisted in `localStorage` / Cache / IndexedDB, read later on a shared computer | Only UI preferences are stored | Done, no test |
| T5 | Web playground | A1 | Clickjacking: another site frames the playground | `frame-ancestors` cannot be set by `<meta>` CSP on GitHub Pages | Open (low) |
| T6 | Web + CI | A3 | Tampered model file (on Hugging Face, in the CI cache, or in the deployed site) | Pinned HF commit + SHA-256 in `scripts/get_model.sh`, re-checked on cache hit and in `web/dist` | Done in CI; not checked in the browser at load |
| T7 | Model pipeline | A3 | Unsafe weight format (pickle) runs code when loaded | ONNX only today; safetensors for any re-export | Done (no pickle in `tools/`), no rule yet |
| T8 | CI / Pages | A4 | A hijacked GitHub Action or a moved tag | Actions pinned to commit SHAs; least-privilege `permissions:` | Done |
| T9 | CI / Pages | A4 | Malicious npm / pip package (install script, typosquat, compromised release) | Exact pins + lockfile; `npm ci --ignore-scripts`; `allowScripts` | Partly (pip without hashes, no update or audit automation) |
| T10 | Repo | A5, A6 | Leaked secret in a commit; direct push to `main` | Hard rule 7; branch protection; secret scanning | Open (no scanning, `main` unprotected) |
| T11 | Android (future) | A1, A2 | Keyboard gets network access, reads clipboard, learns passwords / OTPs | No `INTERNET` permission; sensitive input types skip model, clipboard and history | Not built yet (owner chose not to reuse `android/`) |
| T12 | Desktop / iOS (future) | A1, A6 | Same as T11 on other platforms; secrets in plain files | Same rules; OS secure storage only | Placeholder |
| T13 | Media: emoji / stickers / GIFs (future) | A1 | GIF search sends the typed query to a third party; recents reveal history | Owner decision 2026-12-02: emoji recents in memory only for the page session; offline sticker packs first; online GIF later, off by default, rules in 3.9 | Decided, not built |
| T14 | v2 training data | A7 | Secrets or personal data in the corpus; poisoned scraped text; data without a licence | Scan, filter, licence first (hard rule 6), build in a clean CI environment | Placeholder (`docs/OWN_MODEL.md`) |
| T15 | AI agent features (future, if ever) | A1, A2, A6 | Prompt injection through typed, selected or clipboard text causes side effects | Text is data, never instructions; no side effect without a UI confirmation; schema-checked tool output | Placeholder |

## 3. Rules by area

Each rule has a check. **CI** = a step in `.github/workflows/`; **test** = a script in `web/scripts/` or `tools/model/`; **review** = a line in `.claude/agents/reviewer.md`; **manual** = nobody checks it yet (a gap).

### 3.1 Typed text (all platforms)

| Rule | Check |
|---|---|
| R1. Typed text, clipboard and model input never go to logs, console, analytics, crash reports, error messages, URLs or storage. | test (e2e: no `console` output with a typed sentinel; storage holds no sentinel), review |
| R2. Sensitive fields skip the model, clipboard history and any learning: password, PIN, OTP, card number, and any field the app marks "no personalised learning". | test (Android, future), review |
| R3. Clipboard: write only when the user presses Copy. Never read the clipboard in the background. | review |
| R4. No analytics, crash SDKs or remote config, on any platform. (Hard rule 1.) | CI (same-origin e2e), review |

### 3.2 Web playground (`web/`)

| Rule | Check |
|---|---|
| W1. Every page carries a `<meta>` Content-Security-Policy that allows only our own origin (`default-src 'self'`, `connect-src 'self'`, `object-src 'none'`, `form-action 'none'`). Inline scripts only by SHA-256. | CI (`web/dist` check + live smoke test; tag only today, content check is G14) |
| W2. No HTML from data: `textContent` / DOM APIs for anything typed, fetched or produced by the model. `innerHTML` only with build-time constants, each with a comment saying so. Goal: enforce with Trusted Types (`require-trusted-types-for 'script'`). | review now; CSP later (gap G6) |
| W3. Same-origin only: model, wasm, fonts, icons and eval files are served from our origin; code refuses other origins. | test (e2e and parity block and fail on a foreign request), CI |
| W4. Input fields: `spellcheck="false"`, `autocomplete="off"`, `autocorrect="off"`, `autocapitalize="none"`. | review |
| W5. Browser storage (`localStorage`, `sessionStorage`) holds UI preferences and build state only, never typed text, under `khmerophon.*` keys: theme, accent, panel layout, keyboard shown, engine model choice (`khmerophon.model`, validated on read), landing language (`khmerophon.lang`), the docs panel open or closed (`khmerophon.docs.panel`), the learning guide's chapter-done ticks (`khmerophon.learn.done`, chapter numbers only), and per tab the build hashes already applied (`sessionStorage` `khmerophon.updated`). The keyboard layout is no longer stored (every visit opens in Sing Khmer). Eval rows in `#collect` live in memory only. | test (gap G9; e2e sentinel in `#collect`), review |
| W6. Service worker: same-origin GETs inside its scope only; a cache version is the hash of all files; a half-filled cache is deleted. | review |
| W7. Model files are checked against the pinned SHA-256 before the ONNX session is built (proposed; question 4). Size is checked against the manifest before download. | test (gap G4) |
| W8. No source maps in the deployed site; no secrets or internal URLs in the bundle. | review |

### 3.3 Dependencies and build

| Rule | Check |
|---|---|
| D1. npm: exact versions (`save-exact`), committed lockfile, `npm ci --ignore-scripts` in CI, install scripts only through `allowScripts`. | CI, review |
| D2. Python: exact pins including transitive packages; install with `--require-hashes`. | CI (gap G7) |
| D3. Known-vulnerability check on every pull request (`npm audit --audit-level=high`, `pip-audit`), and Dependabot security updates on. | CI (gap G3) |
| D4. New dependencies need a reason in the PR and a licence in `docs/ATTRIBUTION.md` (hard rule 6). | review |

### 3.4 CI and GitHub

| Rule | Check |
|---|---|
| C1. Every third-party Action pinned to a full commit SHA, with the version in a comment. | review (CI lint later) |
| C2. Workflow-level `permissions: contents: read`; jobs ask only for what they need; `persist-credentials: false` on checkout. | review |
| C3. No `pull_request_target`, no secrets in pull-request jobs; deploy runs only on `main`. | review |
| C4. Secret scanning on every push and PR (gitleaks in CI, plus GitHub secret scanning with push protection). | CI (gap G1) |
| C5. `main` is protected: changes by pull request, CI green, no force-push. | GitHub setting (gap G2) |
| C6. No model binaries or build output in git. | CI (already) |

### 3.5 Model supply chain

| Rule | Check |
|---|---|
| M1. Weights only in safe formats: ONNX, safetensors (GGUF if ever needed). Never pickle (`.bin`, `.pt`, `.pkl`); if `torch.load` is unavoidable, `weights_only=True`. Never `trust_remote_code`. | review |
| M2. Downloads over HTTPS, pinned to a commit (never `main`), SHA-256 checked; a mismatch deletes the file and stops. | CI (already) |
| M3. Export and quantisation run in CI or a clean container, and the release gets a `SHA256SUMS` file; the app bundles the expected hashes. | CI (built for the KV export in `1f1096f`, 2026-12-09: `pages.yml` exports it and checks it against `tools/model/kv.SHA256SUMS`; proven by the first CI run; v2 when it ships) |
| M4. Size check before download and before load (phones and browsers have little memory). | test (gap G4) |
| M5. v2 training data: licence first (hard rule 6), scan for secrets and personal data, filter unverified scraped text for poisoning, keep the filter report with the release. | manual until v2 starts |

### 3.6 Android (future app) and other platforms

| Rule | Check |
|---|---|
| A1. No `android.permission.INTERNET` in the merged manifest. (Hard rule 1.) | CI (inspect merged manifest), review |
| A2. Sensitive input: password / visible password / web password / number password variations, `TYPE_TEXT_VARIATION_*` for OTP-like fields where detectable, and `IME_FLAG_NO_PERSONALIZED_LEARNING` turn off suggestions, model, clipboard history and learning. | test (unit test on `EditorInfo` cases) |
| A3. No background clipboard reads; a clipboard strip (if any) is opt-in and skips sensitive clips. | review |
| A4. Any secret in Android Keystore / iOS Keychain / the OS credential manager; never `SharedPreferences`, `localStorage` or plain files. | review |
| A5. Release signing keys and passwords stay out of the repo (hard rule 7). | CI (secret scan) |

### 3.7 Future AI agent features (only if ever built)

| Rule | Check |
|---|---|
| AG1. Typed, selected and clipboard text is untrusted data: wrapped in clear delimiters, never treated as instructions. | test (prompt-injection suite before release) |
| AG2. No side effect (network, files, messages) without an explicit confirmation in the UI. | review |
| AG3. Tool output is validated against a strict schema before it reaches native code. | test |

### 3.8 Media (emoji, stickers, GIFs)

| Rule | Check |
|---|---|
| E1. Emoji recents live in memory only for the page session (owner decision 2026-12-02): never in `localStorage`, Cache, IndexedDB or a file. | test (e2e sentinel, G9) |
| E2. Sticker packs ship with the app / site (same origin), each with source and licence in `docs/ATTRIBUTION.md` first (hard rule 6). | review |

### 3.9 Opt-in network features (online GIF search, later)

Owner decision 2026-12-02: online GIF search comes later, **off by default**, behind an explicit switch and a privacy notice. Any future opt-in network feature follows the same rules. Draft only; nothing is built.

| Rule | Check |
|---|---|
| N1. **Off by default.** A fresh install / first visit makes no request to the provider. Turning it on is a user action in settings, never a prompt that defaults to yes, never turned on by an update. | test (e2e: default state = same-origin requests only) |
| N2. **Notice before the switch works.** The first time the user turns it on: a plain notice naming the provider, exactly what is sent, and a link to the provider's privacy policy. "Cancel" leaves it off. | review, UI test |
| N3. **What may be sent:** only the search words the user types into the GIF search box (not the text field they were typing in), plus what the provider's API strictly needs (an app key and a content-rating setting). Never the typed text of the main field, clipboard, recents, device ids, locale beyond the language, or a user id. | test (request log: body and URL contain only the search term) |
| N4. **Never in sensitive fields.** In a password / PIN / OTP / card / no-personalised-learning field the GIF panel and its search are not available at all (Android: whole media panel hidden; web: n/a). | test (Android, `EditorInfo` cases) |
| N5. **One named origin.** Only the provider's API and media hosts are allowed, listed by name (web: a separate `connect-src` / `img-src` entry added only when the switch is on, or a separate page; Android: the network code lives in a separate module, see N7). Everything else stays blocked. | CI (e2e allowlist), review |
| N6. **Visible while on.** The GIF panel shows a small "online" label; turning the switch off stops all requests at once and clears any GIF cache. | test |
| N7. **Android: the keyboard itself keeps no `INTERNET` permission.** The GIF fetch must run in a separate component the user opts into (e.g. a companion app or a separate, optional module), so the IME process can never reach the network. Exact design is an open decision before the Android media phase. | CI (merged manifest of the IME), review |
| N8. **No API secret in the repo or the client bundle beyond a public, restricted app key** (hard rule 7); the key is rate- and referrer-restricted at the provider. | CI (secret scan) |

**Proposed hard-rule 1 wording (proposal only, owner decides):**

> 1. **Nothing typed leaves the device.** The keyboard (IME) never declares `android.permission.INTERNET`. The web playground makes no third-party requests at runtime (only its own files). Never send typed text, clipboard, or usage anywhere. No analytics, no crash SDKs.
> **One exception, opt-in only:** an online media search (GIFs) the user turns on in settings after a privacy notice. It is off by default, sends only the words typed into its own search box to one named provider, never runs in sensitive fields, and never gives the keyboard process itself network access. Rules: `docs/SECURITY.md` §3.9.

### 3.10 Code hygiene

| Rule | Check |
|---|---|
| H1. No hardcoded keys, tokens or internal URLs. | CI (secret scan) |
| H2. Any local database uses parameterised queries only. | review |

## 4. Gap audit (read-only, repo at `fec0051`, 2026-12-02)

### 4.1 Already in place

| Rule | Evidence |
|---|---|
| W1 CSP | Generated per page: `web/vite.config.ts:107-135`; checked in `web/dist`: `.github/workflows/pages.yml:163-165`; on the live site: `pages.yml:271` |
| W2 `innerHTML` constants only | 3 uses, all constants with a comment: `web/src/parity.ts:120`, `web/src/ui/icon-dom.ts:6`, `web/src/keyboard/dom/glyphs.ts:17` (header comment `glyphs.ts:4`, constants `:6-11`) |
| R1 no console | `grep -rn "console\." web/src` finds nothing (only `web/scripts/*.mjs`, which are Node tools) |
| W3 same-origin | Code: `web/src/engine/model.ts:139`, `model.ts:258`, `web/src/engine/worker.ts:100`; test: `web/scripts/e2e.mjs:117-118`, `e2e.mjs:881-887`, `web/scripts/parity.mjs:152-155`. Exception: `web/src/parity.ts:99-103` has no origin check (only the CSP blocks it), see G4 |
| W4 input attributes | `web/playground/index.html:82-83` |
| W5 storage = UI prefs | 2026-12-03: + `khmerophon.model` (`web/src/engine/client.ts:34`), `khmerophon.lang` (`web/src/home/i18n.ts:12`), `sessionStorage` `khmerophon.updated` (`web/src/ui/offline.ts:50`, build hashes), `khmerophon.layout` removed; `#collect` keeps rows in memory and its one `innerHTML` is a constant with no row text. Keys: `web/src/theme.ts:13`, `web/src/ui/accent.ts:25`, `web/src/ui/panel.ts:19-20`, `web/src/ui/resize.ts:20`, `web/src/ui/onscreen.ts:21`, `web/src/ui/shell.ts:8`; head script `web/playground/index.html:13` |
| W6 service worker | Same-origin scope: `web/src/sw.js:81`; half-filled cache deleted: `sw.js:45`; version = hash of all files: `web/vite.config.ts:160-166` |
| W8 no source maps | `web/vite.config.ts:194` |
| R3 clipboard write only | `web/src/ui/dom.ts:15-16` |
| Referrer | `<meta name="referrer" content="no-referrer">`: `web/playground/index.html:6` |
| D1 npm | `web/.npmrc:1`, exact devDependencies `web/package.json:23-29`, `allowScripts` `package.json:30-32`, `npm ci --ignore-scripts` `pages.yml:100`; `npm audit` today: 0 vulnerabilities (83 packages) |
| C1 pinned Actions | e.g. `pages.yml:53`, `:68`, `:74`, `:87`, `:115`, `:219`, `:230`, `:254`; `eval.yml:35`, `:39`, `:52`, `:71` |
| C2 permissions | `pages.yml:28-29`, `:41-43`, `:240-242`; `eval.yml:20-21`; `persist-credentials: false` `pages.yml:54-55`, `eval.yml:36-37` |
| C3 deploy only on main | `pages.yml:45`, `:237`; no `pull_request_target` in either workflow |
| C6 no binaries | `pages.yml:57-66`, `.gitignore:2`, `:11-13`, `:18` |
| M2 model pin + hash | Commit pin `scripts/get_model.sh:19`; hashes `:25-30`; mismatch deletes and stops `:46-51`; re-checked on CI cache hit `pages.yml:92-93`; copy into site re-checked `web/scripts/fill-model.mjs:56-57`; `web/dist` re-checked `pages.yml:144-152` |
| M1 no pickle | `grep -rn "pickle\|torch.load\|trust_remote_code" tools/` finds nothing; runtime is `onnxruntime` only (`tools/model/requirements.txt:3-7`) |

### 4.2 Gaps

| # | Rule | Today | Gap | Proposed fix | Effort | Lane |
|---|---|---|---|---|---|---|
| G1 | C4, H1 | No secret-scanning step in `.github/workflows/` (only `pages.yml`, `eval.yml`); GitHub secret scanning and push protection are `disabled` (repo API, 2026-12-02) | A leaked token would go unnoticed in a **public** repo | Turn on secret scanning + push protection (free for public repos); add a gitleaks job pinned by SHA | S | owner (setting) + release (CI) |
| G2 | C5 | `main` has no branch protection (repo API: "Branch not protected") | Anyone with push access (or a stolen token) can push to `main` and deploy | Protect `main`: PR required, `build and test` must pass, no force-push | S | owner (setting) |
| G3 | D3 | `audit=false` in `web/.npmrc:3`; no audit step in CI; Dependabot alerts off (`vulnerability-alerts` 404) and security updates `disabled` | New CVEs in npm / pip / Actions are not reported | Turn on Dependabot alerts + security updates (npm, pip, github-actions); add `npm audit --audit-level=high` and `pip-audit` to CI | S | owner (setting) + web-ui / model-export |
| G4 | W7, M4 | Browser loads the model with no hash or size check before building the session: `web/src/engine/model.ts:255-277`. Hashes are only computed afterwards for the eval report: `web/src/engine/worker.ts:120-130`, `:167`. The service worker precaches files with no hash check (`web/src/sw.js:38-40`) | A wrong or tampered file on the server or in the offline cache is run as-is | Bake the four pinned SHA-256s and sizes into the bundle at build time (from `scripts/get_model.sh`); check size (Content-Length / manifest) before download and SHA-256 before `fromFiles`; on mismatch drop the cache entry and show an error; add an origin check to `web/src/parity.ts:99-103` | M | web-ui |
| G5 | — | No `CODEOWNERS`, no security contact (`.github/` holds only `workflows/`); private vulnerability reporting `enabled: false` (API) | Changes to workflows or `scripts/get_model.sh` get no forced review; reporters have no private channel | `CODEOWNERS` for `.github/`, `scripts/`, `web/vite.config.ts`, `web/src/sw.js`; enable GitHub private vulnerability reporting | S | owner (setting) + release |
| G6 | W2 | CSP has no Trusted Types (`web/vite.config.ts:116-128`); 3 `innerHTML` sinks rely on comments | A future `innerHTML` with data would not be stopped by the browser | Add `require-trusted-types-for 'script'` and one named policy that only accepts the icon / glyph / parity constants (or build those nodes with DOM APIs) | M | web-ui |
| G7 | D2 | `pip install -r tools/model/requirements.txt` without hashes: `pages.yml:96`, `eval.yml:61`; pins have no `--hash` (`tools/model/requirements.txt:3-7`) | A replaced wheel on PyPI would be installed | Generate hashes (`pip-compile --generate-hashes` or `uv pip compile`) and install with `--require-hashes` | S | model-export |
| G8 | R1 (rules) | `CLAUDE.md` hard rules cover the network, passwords and secrets, but not logging, PIN / OTP / card fields, model integrity or CI pinning; reviewer checklist `.claude/agents/reviewer.md:12` has no security lines beyond those | Rules exist in practice but are not written down, so a new lane can break them | Approve the text in section 5.1 and 5.2 | S | lead |
| G9 | R1, W5 | e2e checks the network (`web/scripts/e2e.mjs:881-887`) and one storage key (`e2e.mjs:529`), but not that typed text never reaches `localStorage`, Cache Storage, IndexedDB or the console | A future feature (history, recents) could store typed text without a failing test | e2e: type a unique sentinel, then assert it is absent from all storage and all console messages | S | web-ui |
| G10 | T5 | `<meta>` CSP cannot set `frame-ancestors`; no frame check in the page | The playground can be framed by another site (it cannot read the field, but can overlay it) | Small script: if `window.top !== window.self`, show a "open in its own tab" notice and stop. Or a custom domain behind a host that sets headers | S | web-ui |
| G11 | W1 | `style-src 'self' 'unsafe-inline'` (`web/vite.config.ts:119`) | Lowers CSS-injection protection (low risk: no HTML from data) | Accept for now; revisit when Trusted Types lands | none (accept) | web-ui |
| G12 | A1-A3 | Upstream `android/` reads the clipboard with a listener (`android/app/src/main/java/com/akkhara/keyboard/AkkharaIME.kt:50-51`) and detects only password variations (`AkkharaIME.kt:145-148`; listener registered at `:67`), no `IME_FLAG_NO_PERSONALIZED_LEARNING` | Reference only (not reused, owner decision 2026-12-02); the new app must not copy this | Write A1-A4 into the new app's spec before its first line of code | S (doc) | android-ime (later) |

| G13 | C1 | Repo Actions setting `allowed_actions: all`, `sha_pinning_required: false` (`gh api .../actions/permissions`, 2026-12-02); pins are kept by review only | A new workflow step with a tag (`@v7`) would run | Require SHA pinning and allow only selected actions in the repo settings | S | owner (setting) |
| G14 | W1 | CI only checks that the CSP tag exists (`pages.yml:163-165`, `:271`), not its content | A weakened policy (e.g. no `connect-src 'self'`) would still pass | Also assert `default-src 'self'`, `connect-src 'self'`, `object-src 'none'`, `form-action 'none'` in `web/dist` and on the live site | S | web-ui |

| G15 | Hard rule 3 | The deployed site ships no Apache `LICENSE` / `NOTICE` text and no third-party notices (`docs/ATTRIBUTION.md:70`) | Attribution incomplete in the distributed site | Web Licences view with `LICENSE`, `NOTICE` and third-party notices | M | `licences-page` lane: **in progress** (2026-12-02) |

**Count:** S = 11 (G1, G2, G3, G5, G7, G8, G9, G10, G12, G13, G14) · M = 2 open (G4, G6) + 1 in progress (G15) · L = 0 · accepted = 1 (G11).

Note (owner decision 2026-12-02): the web engine (`web/src/engine/`, a credited port of the upstream Kotlin) will later be rewritten as our own code. G4 (hash and size check at load) can be built into that rewrite if it comes first; rules W3, W7 and R1 apply to the new engine unchanged.

## 5. Proposed changes (text only, for the owner to approve)

### 5.1 `CLAUDE.md` hard rules

Change rule 2 and add rules 8-10:

> 2. **Sensitive fields** (password, PIN, OTP, card number, and any field marked "no personalised learning"): no suggestions, no model, no clipboard history, no storage, no learning.
>
> 8. **Typed text is never logged.** No typed text, clipboard or model input in logs, console, error messages, URLs or storage. Only UI preferences may be stored.
>
> 9. **Model integrity.** Weights only as ONNX or safetensors (never pickle, never `trust_remote_code`). Every model file is pinned to a commit and checked by SHA-256 before it is first used on a device (download or first cache fill); a mismatch stops the load.
>
> 10. **Supply chain.** Dependencies pinned exactly with a lockfile or hashes; install scripts off by default; GitHub Actions pinned to commit SHAs with least-privilege `permissions:`. See `docs/SECURITY.md`.

### 5.2 Reviewer checklist (`.claude/agents/reviewer.md`, new item 4)

> 4. Security (`docs/SECURITY.md`): no typed text in `console`, storage or errors; no `innerHTML` / `outerHTML` / `insertAdjacentHTML` with non-constant data; CSP still in every page; no new origin in the network log; new Actions pinned to a SHA and no new `permissions:`; new dependencies pinned and licensed; model files only ONNX / safetensors with a pinned hash; no secrets in the diff (gitleaks clean).

### 5.3 Task list (prioritised)

| Order | Task | Gaps | Effort | When |
|---|---|---|---|---|
| 1 | Owner: turn on secret scanning + push protection, Dependabot, private vulnerability reporting, required SHA pinning for Actions; protect `main` | G1, G2, G3, G5, G13 | S (settings, ~10 min) | now |
| 2 | Approve and add the `CLAUDE.md` rules and reviewer line | G8 | S | now |
| 3 | CI: gitleaks job, `npm audit`, `pip-audit`, pip `--require-hashes`, CSP content check | G1, G3, G7, G14 | S | now (web track) |
| 4 | e2e sentinel test (storage + console) and frame check | G9, G10 | S | now (web track) |
| 5 | Browser model hash + size check at load | G4 | M | after question 4; with or after `model-kv` lands (it changes the model files), or inside the engine rewrite |
| 6 | Trusted Types in the CSP | G6, G11 | M | next web phase |
| 7 | Android security spec (A1-A5) before the new app starts | G12 | S | when the mobile track starts |
| 8 | Model release pipeline: export in CI, `SHA256SUMS`, bundled hashes | M3 | M | built for the KV export (`1f1096f`, 2026-12-09); met after the first CI run passes; v2 when it ships |
| 9 | v2 data scan / filter / licence report | M5 | L | when v2 starts |

## 6. Open questions for the owner

1. **Security contact.** Use GitHub private vulnerability reporting only, or also an email address in this file?
2. ~~Emoji recents~~ **Decided 2026-12-02:** memory only for the page session (rule E1).
3. ~~GIFs / stickers~~ **Decided 2026-12-02:** offline packs first, online GIF later and opt-in (§3.9). Still open: approve the hard-rule 1 wording in §3.9, and on Android choose how the GIF fetch runs outside the keyboard process (rule N7: companion app vs optional module).
4. **Model hash check in the browser** (G4). Check every load (about 20-40 ms extra on 18.5 MB, to be measured), or only on first download into the offline cache?
5. **Repo settings** (G1, G2, G3, G5). May the `release` lane prepare the settings checklist, with you clicking the switches yourself?
6. **`style-src 'unsafe-inline'`** (G11). Accept as known risk for the playground?

## Reporting a problem

Placeholder until question 1 is answered. Please do not open a public issue for a security problem.
