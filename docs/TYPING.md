# Typing loop contract (web)

Status: **done, 2026-12-02**: E3b built from this contract and merged (0837465); the two port files are deleted, the typing loop is `web/src/engine/typing-session.ts` and `web/src/ui/sing-composer.ts`. Written as E3b step 1. Owner, 2026-12-02: "Yes, E3b after E3": `web/src/engine/session.ts` and `web/src/ui/composer.ts`, credited ports of the upstream typing loop (`AkkharaIME.kt`), are rewritten as our own code, the same clean-room way as the engine (E2). E3 is merged; the rewrite (E3b-2) is built from this file in the `engine-build` session (the one that did E3; owner informed), whose earlier sight of the two files is on record in §7.

**2026-12-09: T1 and T2 built** (owner "yes", `docs/PLAN.md` T1, T2; §8 questions 1 and 2): R-18 (a blank #1 never loses the Latin) and R-19 (Latin deleted to empty is a commit); quirks K-1, K-7 and K-11 are fixed, the fixture was rebuilt with a reviewed diff (§6).

This file says **what** the typing loop does, never how today's code does it. **Same** is proven by the typing golden fixture (§6). It is the sibling of `docs/ENGINE.md` (the engine under the loop) and uses its rule names where they meet (I-*, L-*, O-*, S-*).

How to read the rule tables:

| Column | Meaning |
|---|---|
| Rule | What the code must do. Behaviour only. |
| Example / pinned by | What happens, and the scenarios of `web/test/typing-golden.json` (`ty-*`) or e2e steps (`e2e "…"`) that check it. |
| Learned from | `file:line` on main at `a3cdf68` (after E3), like the "Used by" column of §1.2 and §1.3. `session.ts` and `composer.ts` have the same line numbers there as at `5250993` (E3 swapped their import lines one for one); refs into files E3 deleted (`engine/worker.ts`) are at `5250993`, see git history. For the reviewer only: the implementer must **not** open `session.ts` or `composer.ts` (§7). Paths are under `web/src/` unless shown. |
| Kept as | **Keep** = must stay exactly; the fixture checks it. **Keep (quirk)** = odd, kept for parity (§4); a later fix is its own change with the owner's yes. **Context** = owned by a file that stays (`ui/typing.ts`, the keyboard lane's); listed so the rewrite fits it, not to be rewritten. |

---

## 1. Scope and interface

### 1.1 Files

| File | Today | After E3b |
|---|---|---|
| `engine/session.ts` (164 lines) | Credited port of `AkkharaIME.kt`'s worker loop (predict, requestTop5, show, commit, commitBest, the single-thread executor) | **Rewritten**: our own code, same exports (§1.2), our own header |
| `ui/composer.ts` (288 lines) | Credited port of `AkkharaIME.kt` in Sing mode without the DOM (onText, onSpace, onEnter, onBackspace, onCandidate, onKeepLatin, commitBest) | **Rewritten**: our own code, same exports (§1.3) |
| `ui/typing.ts`, `ui/onscreen.ts`, `keyboard/**` | Our own (keyboard lane): browser events, the field, drawing, the on-screen keyboard | **Stay unchanged.** They call the composer (§1.3, §2.6) |
| `engine/client.ts`, `engine/protocol.ts`, `engine/settings.ts`, `engine/stats.ts`, `engine2/engine2-worker.ts`, `ui/app.ts` | Our own glue: the worker door, the app's wiring | **Stay** (E3 re-pointed their imports) |

E3 (merged into main as `a091021`, 2026-12-02) deleted the five engine port files and the port's `engine/worker.ts`, and changed only the import lines of these two files, so they now take `isBlank`, `PUNCT` and the engine type from wherever E3 points them (the new engine has them at `engine2/text.ts:18`, `engine2/keys.ts:12`, `engine2/engine.ts:44`). The rewrite imports them from there.

### 1.2 `engine/session.ts`: what must stay

| Export | Signature (TypeScript) | Used by | Learned from |
|---|---|---|---|
| IF-1 `QuickEvent` | `{ id: number; text: string; first: string; ms: number }` | `engine/client.ts:23`, `:163-167`; `engine/index.ts:17`; the composer | `session.ts:17` |
| IF-2 `Top5Event` | `{ id: number; text: string; items: string[]; ms: number }` | `engine/client.ts:23`, `:169-173`; `engine/index.ts:17`; `parity.ts:23`, `:200-201` (type only); the composer | `session.ts:18` |
| IF-3 `SessionListener` | `{ onQuick?(e: QuickEvent): void; onTop5?(e: Top5Event): void; onIdle?(): void; onError?(e: unknown): void }` (all optional) | `engine/client.ts:65-67` (`ClientListener extends SessionListener`); `engine2-worker.ts:48-53` | `session.ts:20-28` |
| IF-4 `SerialQueue` | `class { run<T>(task: () => Promise<T>): Promise<T> }`, no constructor arguments | `engine2-worker.ts:36`, `:42` (typing and parity calls share one queue) | `session.ts:30-39` |
| IF-5 `macrotask` | `(): Promise<void>` | `engine2-worker.ts:41` | `session.ts:41-48` |
| IF-6 `TypingSession` constructor | `new TypingSession(engine, listener = {}, opts: { queue?: SerialQueue; yieldEveryMs?: number } = {})`; `yieldEveryMs` default **8**; no queue -> its own | `engine2-worker.ts:45-54` (passes `{ queue }`) | `session.ts:63-69` |
| IF-7 the engine it drives | Any object with `quick(text: string, cancelled?: Cancelled): Promise<string>`, `candidates(text: string, cancelled?: Cancelled): Promise<string[]>` and `settings: { greedyOnly: boolean; top5DelayMs: number }` (read on every use). `Cancelled` = `() => boolean \| Promise<boolean>` (`engine2/search.ts:17`). Type it structurally: the worker's call (`engine2-worker.ts`, which passes its `Engine`) must keep compiling | `engine2-worker.ts:48`, `engine2/engine.ts:97`, `:108` | `session.ts:13-14`, `:51`, `:100`, `:106-107`, `:120` |
| IF-8 methods | `update(text: string): void`, `commit(): void`, `commitBest(): Promise<string>`, `warmUp(text: string): Promise<string>` | `engine2-worker.ts:77`, `:196`, `:202`, `:205`, `:211` | `session.ts:91`, `:136`, `:148`, `:161` |
| IF-9 members nothing outside reads (after E3) | `readonly engine` (the engine given), `readonly latency: LatencyLog` (`engine/stats.ts`), `get text(): string` (the buffer), `get shown(): { items: readonly string[]; forText: string }`. Keep them with this meaning (cheap, and `index.ts` exports the class) | before E3 only the port's worker (`engine/worker.ts:78`, `:222` at `5250993`), deleted in E3 | `session.ts:51-52`, `:71-78` |

`engine/index.ts:17` re-exports `TypingSession`, `SerialQueue`, `SessionListener`, `QuickEvent`, `Top5Event`: the names stay.

### 1.3 `ui/composer.ts`: what must stay

| Export | Signature | Used by | Learned from |
|---|---|---|---|
| IF-10 `PUNCT` | re-export of the engine's set of the five marks `, . ? " !` (ENGINE I-1) | `ui/typing.ts:18`, `:376` | `composer.ts:23`, `:27` |
| IF-11 `ComposerEngine` | `{ update(text: string): void; commit(): void; commitBest(): Promise<string> }`; `EngineClient` is one (`client.ts:248-264`) | `ui/app.ts:59` | `composer.ts:30-34` |
| IF-12 `Suggestions` | `{ forText: string; items: string[]; kind: 'quick' \| 'top5'; ms: number }` | `ui/typing.ts:500-517`, `:554-605` (reads `forText`, `items`, `kind`, `ms`) | `composer.ts:36-42` |
| IF-13 `dropLast` | `(s: string): string`: `s` without its last code point (a surrogate pair is one) | `ui/typing.ts:18`, `:276` | `composer.ts:51-55` |
| IF-14 `Composer` constructor | `new Composer(engine: ComposerEngine, onChange: () => void)` | `ui/app.ts:59` (`onChange` = `view.render()`) | `composer.ts:75-78` |
| IF-15 fields | `committed: string`, `buffer: string`, `live: Suggestions \| null`, `top5: Suggestions \| null`, `ready: boolean`, `failed: boolean`: plain public fields (no getters that build new objects: the view keys on `top5`'s identity, M-4); `failed` is **written** by the app (`app.ts:143`), the others only read outside | `ui/typing.ts` (reads), `ui/app.ts:143` | `composer.ts:58-65` |
| IF-16 getters | `busy: boolean`, `pending: { latin: boolean; text: string }[]` | `ui/typing.ts:216`, `:228`, `:242`, `:308`, `:468`, `:492`, `:500`, `:555`, `:581` | `composer.ts:81-89` |
| IF-17 engine events | `setReady()`, `setFailed()`, `onQuick(e: QuickEvent)`, `onTop5(e: Top5Event)`, `onIdle()`, `onError()` (called with no argument), `settingsChanged()` | `ui/app.ts:50-57`, `:144`, `:147` | `composer.ts:92-133` |
| IF-18 user actions | `input(text)`, `literal(text)`, `commitBest(mark: string)`, `enter()`, `backspace()`, `pick(i: number): boolean`, `keepLatin()`, `clear()`, `typeText(text: string): string`, `finish(): Promise<string>`; all others return `void` | `ui/typing.ts:128`, `:141-147`, `:176`, `:195`, `:217`, `:244-245`, `:285`, `:308-310`, `:377`, `:380`, `:430-431`, `:435` | `composer.ts:137-223` |

Nothing else of either file is used outside it. New private helpers are free; new exports need a reason in the review.

### 1.4 What crosses the worker boundary (typing part of `protocol.ts`)

The composer runs on the page, the session in the engine worker; `EngineClient` and the worker's message handler (glue that stays) connect them.

| Page -> worker | Sent when (composer) | Worker does (glue + session) |
|---|---|---|
| `update {text}` | The Latin changed and no commit waits (H-3, H-4); before a waiting commit's `commitBest` (H-2); after a drain (H-5); after `setReady` / `settingsChanged` (R-15, R-17) | `engine.resume()`, `session.update(text)` (`engine2-worker.ts:200-203`) |
| `commit` | Every commit done on the page without the worker (R-4, R-11), a clear or a drain when the last Latin sent is not `''` (H-4, R-12, H-5), and the Latin deleted to empty when no commit waits (R-19) | `session.commit()`, then the engine's caches emptied (`engine2-worker.ts:204-207`, ENGINE S-6) |
| `commitBest {req}` | A commit that needs the worker's #1 (R-5, H-2) | `session.commitBest()` -> `committed {req, best}`; no session -> `best: ''`; an error -> `best: ''` then `error`; the caches emptied after (`engine2-worker.ts:208-219`) |
| `forget` | Not the composer: `EngineClient` when the page is hidden (`client.ts:94-96`, `:102`) | The engine's caches emptied, nothing kept until the next `update` (SEC-3) |
| `settings {settings}` | Not the composer: the experiment panel (`app.ts:60`) | `session.commit()`, a new engine and session on the same queue, reply `settings` (W-8) |

| Worker -> page | Session event | Page does (client + app) |
|---|---|---|
| `quick {id, text, first, ms}` | `onQuick` (W-2) | `composer.onQuick(e)` (`app.ts:50`) |
| `top5 {id, text, items, ms}` | `onTop5` (W-3) | `composer.onTop5(e)` (`app.ts:51`) |
| `idle` | `onIdle` (W-1) | `composer.onIdle()` (`app.ts:52`) |
| `error {message}` | `onError` (Q-5) | `composer.onError()` (`app.ts:53-56`) |
| `committed {req, best}` | the answer to `commitBest` | resolves that `commitBest()` promise (`client.ts:176`) |
| `settings`, `loaded`, `loadFailed` | glue | `composer.settingsChanged()` (`app.ts:57`); `failed = false` then `setReady()` / `setFailed()` (`app.ts:143-147`) |

`EngineClient` also answers every waiting `commitBest()` with `''` when it replaces or loses the worker (`restart`, `retry`, `terminate`, a worker error: `client.ts:149-153`, `:117`, `:222`, `:236`, `:282`). See H-6.

---

## 2. Behaviour

### 2.1 Queue, yield and cancel (`session.ts`)

| Rule | Example / pinned by | Learned from | Kept as |
|---|---|---|---|
| Q-1. `SerialQueue.run(task)`: tasks run one at a time, in the order given. The next starts once the previous **settles** (fulfilled or rejected), as a promise reaction: no macrotask in between, so no message is handled between two tasks. A failing task never stops the queue; `run` returns the task's own promise (its rejection reaches that caller only). | Warm-up, then typing, then parity calls on one queue; new settings share it (`ty-settings-during-top5`) | `session.ts:30-39` | Keep |
| Q-2. `macrotask()`: resolves after one macrotask: one message through a fresh `MessageChannel`, whose port is closed after. | Every yield in the traces | `session.ts:41-48` | Keep |
| Q-3. The cancel check handed to the engine for a #1 or a top-5 task is async: if at least `yieldEveryMs` ms (default 8) have passed since the last yield, it awaits one `macrotask()` (so waiting messages, i.e. newer keys, are handled) and notes the time; then it answers **outdated** = a newer request exists. The "last yield" time is set when each #1 or top-5 task starts. Work shorter than `yieldEveryMs` never yields, so it is never cancelled. The engine calls the check before every decoder step (ENGINE O-1). Yielding never changes a result. | Keys 1 ms apart: `quick "nh j"` cancelled at step 4, after one yield at 8 ms (`ty-type-fast`); a pick or new settings stop a running top-5 at its next check (`ty-commit-during-top5`, `ty-settings-during-top5`) | `session.ts:56`, `:68`, `:80-88`, `:98`, `:118` | Keep |
| Q-4. A task already outdated when it starts does nothing (no engine call); a result outdated when it comes back is dropped (no event, not shown). Outdated = `update`, `commit` or `commitBest` was called after the task's request. | `ty-type-fast` (17 of the 22 texts typed never reach the engine), `ty-late-events` | `session.ts:58`, `:93`, `:97`, `:101`, `:117`, `:121`, `:140`, `:152` | Keep (ENGINE O-3) |
| Q-5. An engine error in a #1 or top-5 task -> `onError(error)`, nothing shown, no top-5 timer; the queue goes on. This holds for an outdated task too, and for an error thrown by a listener inside the task. An error in `commitBest`'s own #1 rejects `commitBest()` (the worker answers `committed ''`, then `error`). Error messages are the engine's fixed words (ENGINE S-5). | `ty-error-update`, `ty-error-while-waiting` | `session.ts:109`, `:126`, `:155`; `engine2-worker.ts:213-216` | Keep |
| Q-6. Time and timers: the session looks up `setTimeout`, `clearTimeout`, `MessageChannel` and `performance.now` in the global scope each time it uses them (never keeps them from module load) and uses no other clock, timer or yield (no `Date.now`, `requestAnimationFrame`, `requestIdleCallback`, `scheduler`). The composer uses none at all (SEC-6). | The fixture's harness swaps exactly these four for its virtual clock after loading the files (§6) | `session.ts:42-47`, `:82-84`, `:94`, `:98-99`, `:102`, `:107`, `:118-119`, `:122`, `:141`, `:151` | Keep |

### 2.2 The worker-side session (`TypingSession`)

| Rule | Example / pinned by | Learned from | Kept as |
|---|---|---|---|
| W-1. `update(text)`: the buffer becomes `text`, a new request starts (Q-4), a waiting top-5 timer is cancelled. A **blank** text (ENGINE X-1: only whitespace, NBSP included) -> `onIdle()` and nothing is queued. | A lone tab typed -> `idle` (`ty-tab-enter`). Latin deleted to empty no longer arrives here as `update ''`: the page sends `commit` (R-19) | `session.ts:91-95` | Keep |
| W-2. Otherwise one #1 task is queued: skip if outdated; note the start time; `first = await engine.quick(text, check)` (Q-3); drop if outdated; `ms` = now - start; push `ms` to `latency.quick`; show `[first]` (W-4); `onQuick({id, text, first, ms})`; then, unless `greedyOnly`, start the top-5 timer: `setTimeout(top5DelayMs)`, started only **after** the #1 is posted. | 40 ms per key: a #1 after every key, the top-5 248 ms after the last key (`ty-type-pause`); `ty-sentence` | `session.ts:96-110` | Keep |
| W-3. When the timer fires: the buffer and request **now**; blank -> nothing. Else one top-5 task is queued: skip if outdated; note the start; `top = await engine.candidates(text, check)`; drop if outdated **or empty** (an empty top-k is never shown, the #1 stays); `ms`; push to `latency.top5`; show `top`; `onTop5({id, text, items: top, ms})`. With `greedyOnly` never; with `top5DelayMs` 0 the timer still runs (a macrotask after the #1). | `ty-type-pause`, `ty-greedy-only`, `ty-top5-delay-0`, `ty-top5-empty` | `session.ts:106-108`, `:112-127` | Keep |
| W-4. "Shown" (what the worker believes is on screen): the last #1 or top-5 list, kept only if it belongs to the buffer at that moment, with the text it belongs to. `update()` does **not** clear it: back to the same Latin, the old list is the shown one again. | `ty-mark-in-flight`: the page has not drawn the #1 yet, the worker answers the commit with it; `ty-back-to-shown`: `abcdefghi`, Backspace, `.` -> the earlier top-5 #1 `A[abcdefgh]` at once | `session.ts:59-60`, `:129-133` | Keep |
| W-5. `commit()`: buffer and shown emptied, a new request (running work stops at its next check, queued work is skipped), the timer cancelled. Sends nothing. | `ty-commit-during-top5` | `session.ts:136-142` | Keep |
| W-6. `commitBest()`: empty buffer -> `''`. Else: timer cancelled, a new request (background work for this text stops); `best` = the first item of the shown list if that list belongs to exactly this buffer and has at least one item (a `''` item counts), else `engine.quick(buffer)` queued behind running work **without** a cancel check (new settings or a commit meanwhile do not stop it); then `commit()`; resolve `best`. | `ty-mark-before-quick` (queued #1), `ty-mark-in-flight`, `ty-keep-busy`, `ty-back-to-shown` (the shown #1, no engine call), `ty-settings-during-commit` (no cancel), `ty-empty-first-in-flight` (a `''` #1 answered from the shown list; the page then puts the Latin in, R-18) | `session.ts:148-158` | Keep (ENGINE I-10) |
| W-7. `warmUp(text)`: `engine.quick(text)` queued, no cancel check, no event, not in the latency log; the buffer is not touched. | Every scenario with a load: the warm-up #1 runs first, typing waits behind it (`ty-before-ready`) | `session.ts:160-163`; `engine2-worker.ts:75-77` | Keep |
| W-8. One session per engine (settings). On new settings the worker calls the old session's `commit()` (its work stops), builds a new engine and session on the **same** queue, and replies `settings`. | `ty-settings` (k = 3 -> 3 items), `ty-settings-during-top5` | `engine2-worker.ts:45-54`, `:194-199` | Keep (glue) |
| W-9. `ms` in an event = the engine time of that result: from the task's start (after the outdated check) to the result; queue waiting not included. The page shows it ("#1 greedy 6.0 ms", "top-5 · 36 ms") and the panel's latency log comes from it (`client.ts:165`, `:171`). | Virtual ms in every `quick` / `top5` event of the fixture | `session.ts:99-103`, `:119-123` | Keep |
| W-10. `id` in an event = the request it answers (rises with every `update`, `commit` and `commitBest`). Nothing reads it today; the fixture does not pin it. | — | `session.ts:58`, `:93`, `:105`, `:125` | Keep (informative) |

### 2.3 The composer's state (`Composer`, on the page)

| Rule | Example / pinned by | Learned from | Kept as |
|---|---|---|---|
| M-1. `committed` = the text so far (what Copy copies, `#result`'s `data-text`); `buffer` = the Latin being typed (the field's value). Both start `''`. | every scenario's `state` and `final` | `composer.ts:58-59` | Keep |
| M-2. `live` = the suggestions for **exactly** `buffer` (null: none yet): `{forText, items, kind: 'quick' \| 'top5', ms}` of the last `quick` or `top5` event taken (R-3). | `ty-type-pause` | `composer.ts:60-61` | Keep |
| M-3. `ready` = the model is loaded: set by `setReady()`, never unset (it stays true while a new engine loads after a switch). `failed` = Basic mode: set by `setFailed()`, cleared only by the app before `setReady()` after a Retry. | `ty-before-ready`, `ty-restart-type-mark` | `composer.ts:64-65`, `:92-103`; `app.ts:143-147` | Keep (its K-1 loss is fixed by R-18) |
| M-4. `top5` = the last top-5 list. It stays (drawn stale and disabled) while the Latin changes; it goes when the Latin becomes blank, on every commit of the Latin, and is replaced by the next top-5. `live` goes as soon as the Latin changes to anything it does not belong to. `top5` holds the **same object** until it is replaced (after a top-5 event `live` and `top5` are that one object): the view remembers the Alt + arrow choice by that identity (`ui/typing.ts:99-100`, `:345-352`, `:601`). | `ty-stale-top5`, `ty-pick-stale`; the fixture numbers each top-5 object it sees (`top5Ref`) | `composer.ts:63`, `:113`, `:140-141`, `:232-236` | Keep |
| M-5. `busy` = a commit is being worked on or ops are queued (H-1). | `ty-mark-before-quick` | `composer.ts:81-83` | Keep |
| M-6. `pending` = the queued ops not yet in `committed`, in order: a commit waiting for the worker as `{latin: true, text: Latin + mark}`, queued text as `{latin: false, text}`; deletes and clears show nothing. The op being worked on stays in the list until it is done. | `ty-mark-before-quick` (`"nh tv psar."` dimmed), `ty-keep-busy` (`["ab.", "cd"]`) | `composer.ts:86-89`, `:277` | Keep |
| M-7. `dropLast(s)`: `s` without its last code point (a surrogate pair is one; anything else is one UTF-16 unit). | `ខ្ញុំ` -> `ខ្ញុ`; `😀` gone whole (`ty-backspace-text`) | `composer.ts:51-55` | Keep |
| M-8. `onChange()` is called after every change of anything above, so the view (which redraws all from the state) never shows an old state. Within one call: the state changes first, then the messages to the worker go out (e.g. `update`, then `commitBest`), then `onChange()`. An op that applies at once (H-1) is applied before the draw, so the view never sees it pending. Several calls with the same state are harmless (the fixture records distinct states only). | Every scenario: the trace's `state` events are the distinct states drawn, in order with the messages; `final.drawn` = the end state was drawn; `ty-space` (the literal space is drawn already in, never pending) | `composer.ts:96`, `:102`, `:108`, `:114`, `:120`, `:132`, `:143`, `:162`, `:244`, `:250`, `:278`, `:286` | Keep |
| M-9. "Latin typed" means `buffer` is **not empty** (a lone tab counts) everywhere: `commitBest`, `enter`, `keepLatin`, `finish`, the resend of H-5, and the view's Backspace. "Blank" (only whitespace, ENGINE X-1) is used only by `input` (dropping `top5`) and `onIdle`. | A tab, then Enter: a commit of nothing, no newline (`ty-tab-enter`) | `composer.ts:141`, `:118`, `:154`, `:169`, `:188`, `:220`, `:283` | Keep |

### 2.4 The composer's actions

| Rule | Example / pinned by | Learned from | Kept as |
|---|---|---|---|
| R-1. `input(text)` (the field's value changed: a letter, Backspace inside the Latin, a cursor edit, a phone keyboard's composition): equal to `buffer` -> nothing at all. Else `buffer = text`; `live` dropped unless it is for `text`; a blank `text` drops `top5`; not busy -> sent (H-4), except an empty `text`: R-19; `onChange()`. | `ty-type-pause`, `ty-paste-plain`, `ty-delete-to-empty`, `ty-stale-top5`, `ty-ime-compose` | `composer.ts:137-144` | Keep |
| R-2. `literal(text)`: a non-empty text queued as text (H-1: after any waiting commit); `''` does nothing. Used for a space with no Latin, a newline, a mark after a chosen suggestion, a word suggestion. | `ty-space`, `ty-chosen-mark` | `composer.ts:147-149` | Keep |
| R-3. `onQuick(e)` and `onTop5(e)` are taken only when not busy and `e.text === buffer`: `onQuick` -> `live = {forText, items: [first], kind: 'quick', ms}`; `onTop5` -> `live = top5 = {forText, items, kind: 'top5', ms}`. `onIdle()` is taken only when `buffer` is blank: `live = null`. Each taken event calls `onChange()`. | A #1 and an `idle` for older Latin arrive after `b` was typed: ignored (`ty-late-events`) | `composer.ts:105-121` | Keep |
| R-4. `commitBest(mark)`, fast path. No Latin -> `literal(mark)`. Else the Latin and `live` are taken, the buffer reset (`buffer`, `live`, `top5` emptied); if ready, not failed, not busy and `live` belongs to exactly that Latin with at least one item: `committed += live.items[0] + mark` at once (a blank `live.items[0]`: the Latin as typed, R-18), the worker is told `commit`, nothing counts as sent (H-4), `onChange()`. | #1 on screen: `Q[nh tv].` (`ty-mark-after-quick`); after the top-5: `A[nh tv].` (`ty-mark-after-top5`); emoji, leaving Sing Khmer (`ty-insert-emoji`, `ty-leave-sing`); a `''` #1: `a=.` (`ty-empty-first`, `ty-t1-enter`, `ty-t1-insert-emoji`, `ty-t1-leave-sing`) | `composer.ts:152-164` | Keep (ENGINE I-2) |
| R-5. `commitBest(mark)`, waiting path: otherwise (busy, or no #1 on screen for this Latin) a commit op `{Latin, mark}` is queued (H-1, H-2). | Mark 1 ms after the last key: pending `nh tv psar.`, then `Q[nh tv psar].` (`ty-mark-before-quick`); a tab only: `.` (`ty-blank-buffer`, ENGINE I-5) | `composer.ts:165`, `:254-276` | Keep |
| R-6. `commitBest(mark)` when not ready or failed (Basic mode, or the model still loading): the Latin + mark queued as text (as typed), never sent to the worker. | `nh tv.` before the model is ready (`ty-before-ready`); `nh tv.\nsok` in Basic mode (`ty-load-failed`) | `composer.ts:157` | Keep (ENGINE I-11) |
| R-7. `enter()`: Latin typed -> `commitBest('')` (no newline); none -> `literal('\n')`. | `Q[nh tv]\nQ[sok]` (`ty-enter`); pasted lines (`ty-paste-newline`) | `composer.ts:168-171` | Keep (ENGINE I-8) |
| R-8. `backspace()`: a delete op queued (H-1); when its turn comes it removes the last code point of `committed` (M-7). Only called with no Latin typed (`typing.ts` decides, V-4). | `ty-backspace-text`; while a commit waits, after it (`ty-backspace-while-busy`) | `composer.ts:174-176`, `:261` | Keep (ENGINE I-9) |
| R-9. `pick(i)`: only when not busy, `live` exists and belongs to exactly `buffer`, and `0 <= i < live.items.length` -> commits `live.items[i]` (R-11; a blank item: the Latin as typed, R-18), returns `true`; otherwise returns `false` and changes nothing. | `[true, false, false, true]` (`ty-pick`); stale list (`ty-pick-stale`); busy (`ty-pick-busy`); chosen + mark (`ty-chosen-mark`); the `''` #1 button: `a=` (`ty-t1-pick-best`) | `composer.ts:179-184` | Keep (ENGINE I-11) |
| R-10. `keepLatin()`: Latin typed -> commits the Latin **exactly as typed** (trailing spaces too) (R-11); none -> nothing. | `nh tv ` with its space (`ty-keep`); queued as text while busy (`ty-keep-busy`) | `composer.ts:187-189` | Keep (quirk K-6) |
| R-11. A commit of a known text (`pick`, `keepLatin`): the buffer reset; busy -> queued as text; else `committed += text` at once, the worker told `commit`, nothing counts as sent, `onChange()`. | `ty-pick`, `ty-commit-clears` | `composer.ts:238-245` | Keep |
| R-12. `clear()`: the buffer reset; a clear op queued (`committed = ''` when its turn comes: after any waiting commit); afterwards, if not busy and the last Latin sent (H-4) is not `''`, the worker is told `commit`. | `ty-clear`; while a commit waits, the text ends empty (`ty-clear-busy`); after Latin deleted to empty, no second `commit` (that delete already sent one, R-19: `ty-delete-then-clear`) | `composer.ts:191-195`, `:262` | Keep |
| R-13. `typeText(text)`: text arriving in one piece (a paste, a phone keyboard's word), CR removed, typed through the rules from an empty buffer, character by character: `, . ? " !` -> `commitBest(mark)` of the Latin so far; `\n` -> `commitBest('')` then `literal('\n')`; a space with no Latin so far -> `literal(' ')`; anything else joins the Latin. Before each `commitBest`, the Latin of that piece is put into `buffer` directly: nothing is sent and `live` / `top5` stay, so a #1 on screen for exactly that piece is used (R-4). After the last character `buffer` is emptied and the Latin left goes through `input()` (sent if not busy); it is also returned. | `nh tv psar, tos nham bay` -> `Q[nh tv psar], ` + Latin `tos nham bay` (`ty-paste-marks`); `ty-paste-leading-space`, `ty-paste-newline`, `ty-paste-into-buffer` (the #1 on screen is used) | `composer.ts:202-216` | Keep (ENGINE I-6, I-8) |
| R-14. `finish()` (Copy): Latin typed -> `commitBest('')`; then wait until nothing is queued; resolve with `committed`. | `ty-finish`, `ty-finish-busy`, `ty-finish-empty` (`''`) | `composer.ts:219-223`, `:285` | Keep |
| R-15. `setReady()`: `ready = true`; nothing counts as sent; not busy -> the Latin is sent (again, even if the worker already has it). | Typed during the load: `update "sok"` again at ready, a second #1 for it (`ty-before-ready`) | `composer.ts:92-97` | Keep (quirk K-4) |
| R-16. `setFailed()`: `failed = true`, a commit waiting for the worker goes in as typed (H-6), `onChange()`. `onError()`: the same abort, no other change. | `ty-load-failed`, `ty-failed-while-waiting`, `ty-error-while-waiting` | `composer.ts:99-103`, `:123-125` | Keep |
| R-17. `settingsChanged()` (the worker started a new session with an empty buffer): nothing counts as sent, `live = null`, not busy -> the Latin sent again, `onChange()`. `top5` stays (stale). | `ty-settings` | `composer.ts:128-133` | Keep |
| R-18. (T1, 2026-12-09) A #1 that is blank (ENGINE X-1: `''` or only whitespace) never replaces Latin that is not blank: the Latin goes in **as typed** instead. Applies wherever a #1 is inserted: the #1 on screen (R-4: a mark, Enter, an emoji, leaving Sing Khmer, Copy), the worker's answer to a waiting commit (H-2, H-6: `''` when the worker has no session, the commit's own #1 failed, or `EngineClient` replaced or lost the worker) and a picked item (R-9). Blank Latin (a lone tab) still commits nothing (K-9). | `a=` + `.` -> `a=.` (`ty-empty-first`, `ty-empty-first-in-flight`, `ty-t1-*`); engine switch while waiting -> `nh tv psar.` (`ty-restart-waiting`); `sok.` during a reload (`ty-restart-type-mark`); own #1 failed -> `ab%.` (`ty-error-update`) | `sing-composer.ts` `orLatin` | Keep (fixes K-1, K-11) |
| R-19. (T2, 2026-12-09) `input('')` when not busy (the Latin deleted to empty: Backspace, a cut, an IME composition cancelled): if the last Latin sent (H-4) is not `''`, the worker is told `commit` instead of `update ''` (it empties its buffer and the engine's caches, SEC-2); nothing counts as sent. The Latin typed while the model loads is sent too (the worker without a session ignores it), so the `commit` goes out then as well and is ignored the same way. While busy it waits for the drain (H-3, H-5: the same step). | `commit` at the last Backspace, cache `[]` (`ty-delete-to-empty`, `ty-stale-top5`, `ty-t2-*`, `ty-ime-compose`, `ty-basic-delete`); a later Clear sends nothing more (`ty-delete-then-clear`); while a commit waits: nothing extra (`ty-t2-delete-busy`) | `sing-composer.ts` `input`, `latinGone` | Keep (fixes K-7) |

### 2.5 Hand-off to the worker (the composer's op queue)

| Rule | Example / pinned by | Learned from | Kept as |
|---|---|---|---|
| H-1. One queue of ops (text, delete, clear, commit), applied in order. Text, delete and clear apply at once; only a commit op waits for the worker. Ops queued behind a waiting commit apply after it, in order, so the text always reads in typing order. When nothing waits, an op is applied before the call that queued it returns. | `ty-marks-queued` (`Q[nh tv],Q[sok sabay].`), `ty-backspace-while-busy`, `ty-clear-busy`, `ty-keep-busy`, `ty-finish-busy` | `composer.ts:247-279` | Keep |
| H-2. A commit op's turn: if ready and not failed, its Latin is sent (H-4: only if it is not the last thing sent), then the worker's `commitBest()` is awaited (raced with the abort of H-6); afterwards nothing counts as sent (the worker emptied its buffer); `committed += answer + mark` (a blank answer: the Latin as typed, R-18). Not ready or failed by then -> the Latin itself. | `ty-mark-before-quick`, `ty-marks-queued` | `composer.ts:263-275` | Keep |
| H-3. While busy, a changed Latin is **not** sent (an `update` sent now would be emptied by the worker's `commitBest`); it is held back and sent once the queue is empty (H-5). | Typing `sok` while `tos nham bay.` waits: `update "sok"` only after the commit (`ty-type-on-after-mark`) | `composer.ts:19-21`, `:142` | Keep |
| H-4. The composer remembers the last Latin it sent, `''` meaning none. It sends the Latin only when it differs from that, and then remembers it. The memory is reset to `''` after every commit (R-4, R-11, H-2, H-5), `setReady()` and `settingsChanged()`, so the next non-empty Latin always goes out. `''` is never sent: Latin deleted to empty is a `commit` (R-19), which also leaves `''`. | The same Latin twice: one `update` (`ty-update-dedupe`); `ty-delete-then-clear` | `composer.ts:71`, `:226-230` | Keep (K-7 fixed by R-19) |
| H-5. When the queue is empty again: Latin typed meanwhile -> sent (its suggestions resume); none, but the last Latin sent (H-4) is not `''` -> the worker is told `commit` (the same step as R-19). Then every `finish()` waiting resolves, and `onChange()`. | `ty-type-on-after-mark`, `ty-keep-busy`, `ty-before-ready` (`commit` after a Basic-mode mark) | `composer.ts:283-286` | Keep |
| H-6. Abort: `setFailed()` or `onError()` while a commit op waits -> that commit takes its Latin as typed. An answer from the worker that arrives first wins; a blank one (`''` comes when the worker has no session, e.g. a mark while a new engine loads, when the commit's own #1 failed or was `''`, or from `EngineClient` when it replaces or loses the worker) becomes the Latin as typed (R-18): the Latin is never lost. An error from other work aborts a commit the worker would still have answered. | `ty-restart-waiting`, `ty-restart-type-mark`, `ty-error-update` (Latin as typed, then `.`); `ty-error-while-waiting` (`ab%.` as typed); `ty-failed-while-waiting`; `ty-t1-mark-waiting`, `ty-t1-queued` | `composer.ts:72`, `:101`, `:124`, `:268-272`; `client.ts:149-153`; `engine2-worker.ts:209`, `:213-216` | Keep (quirk K-2; K-1 fixed by R-18) |
| H-7. While ops remain after one is applied, `onChange()` runs (pending shrinks step by step); and once at the end. | `ty-keep-busy`: `Q[ab].` drawn with `cd` pending, then `Q[ab].cd` | `composer.ts:278`, `:286` | Keep |

### 2.6 The view around it (`ui/typing.ts`, stays: context for the rewrite)

| Rule | Pinned by | Learned from | Kept as |
|---|---|---|---|
| V-1. After every draw the Sing field (`#sing`) holds exactly `composer.buffer`: when they differ (and no IME composition runs) the view writes the value and puts the caret at the end. A commit therefore empties the field; writing the value is not an edit the browser can undo. | e2e "tap candidate" (input cleared), "keyboard rules" | `ui/typing.ts:448-455` | Context |
| V-2. A typed character first meets the rules: one of the five marks -> the chosen suggestion (V-10) and the mark, else `commitBest(mark)`; a space with no Latin -> `literal(' ')`; anything else goes into the field. | e2e "keyboard rules", "keyboard tap"; `ty-space` | `ui/typing.ts:374-382` | Context |
| V-3. An on-screen key types like a real key: `document.execCommand('insertText')` at the caret (the selection replaced, the caret after it, the browser's undo kept, an `input` event fires); if the browser refuses, `setRangeText` and the same input handling. | e2e "keyboard tap" (`tav`, caret 2) | `ui/typing.ts:256-266` | Context |
| V-4. Backspace: Latin in the field -> deletes in the field like the real key (`execCommand('delete')`, else `setRangeText` with `dropLast`); field empty -> `composer.backspace()` once while busy, else once per code point of the last grapheme if it is an emoji (ZWJ sequence, flag, keycap), else once. | e2e "keyboard rules", "keyboard tap"; `ty-backspace-text` | `ui/typing.ts:51-60`, `:213-219`, `:268-279`, `:403` | Context |
| V-5. Real keys: `beforeinput` `insertText` -> V-2 (prevented when taken); `insertLineBreak` / `insertParagraph` and `keydown` Enter -> the chosen suggestion, else `composer.enter()`; `keydown` Backspace with an empty field -> V-4. | e2e "keyboard rules", "desktop keys" | `ui/typing.ts:281-287`, `:384-403` | Context |
| V-6. The field's value changed by a paste or a phone keyboard: a value with a mark, CR or LF, or starting with a space while no Latin is typed -> `composer.typeText(value)`; else `composer.input(value)`. | e2e "paste"; `ty-paste-*` | `ui/typing.ts:422-432` | Context |
| V-7. IME composition (phone keyboards): while composing, `input` events go to `composer.input(value)` as they are; the rules run at `compositionend`. | — | `ui/typing.ts:118-130` | Context |
| V-8. The output well (`#result`): `committed` as text, then each pending piece (Latin ones dimmed, `lang="km-Latn"`), then the Latin being typed; a placeholder when all are empty; `data-text` = `committed`. Only `textContent`, never HTML. | e2e reads `data-text` everywhere | `ui/typing.ts:463-495` | Context |
| V-9. The #1 (`#best`) is fresh when `live` belongs to `buffer` and not busy (else the previous #1 dimmed, disabled); the top-5 row draws `top5` (chips disabled when stale) and a "keep as typed" chip while Latin is typed and not busy; a tap -> `pick(i)` / `keepLatin()`, focus back to the field. | e2e "type nh tv psar", "tap candidate" | `ui/typing.ts:132-145`, `:497-518`, `:551-617` | Context |
| V-10. Alt / Option + ← → choose a chip of a fresh row (owner); Enter or a mark then inserts it (`pick(i)` or `keepLatin()`, then `literal(mark)`); the choice is used up either way. In Sing Khmer, Alt / Option + 1…5 type nothing (owner K7). | e2e "layout keys (Windows)", "layout keys (Mac)"; `ty-chosen-mark` | `ui/typing.ts:289-332`, `:404-419` | Context |
| V-11. Layouts: Khmer (NiDA) and English keys go straight into the text through `commitBest(text)` with no Latin (= `literal`); leaving Sing Khmer with Latin typed -> `commitBest('')`; an emoji from the panel -> `commitBest(emoji)` (#1, then the emoji). Copy -> `finish()`, Clear -> `clear()`. | e2e "layouts", "emoji panel", "copy"; `ty-insert-emoji`, `ty-leave-sing` | `ui/typing.ts:146-147`, `:167-197`, `:434-445` | Context |

---

## 3. Security built in

| Rule | Check |
|---|---|
| SEC-1. No typed text (Latin, Khmer, suggestions) in logs, `console`, error messages, storage, URLs or `performance` marks. Neither file logs anything; errors passed on are the engine's fixed words (ENGINE S-5). | review, `grep -n console` on both files; e2e sentinel (SECURITY G9) |
| SEC-2. Every commit of Latin reaches the worker as `commit` or `commitBest` (R-4, R-11, R-12, H-2, H-5), and so does Latin deleted to empty (R-19, T2: the old K-7 gap), so the worker empties the engine's caches of typed text each time (ENGINE S-6, owner decision 4, `docs/PLAN.md` E-4). T1 (R-18) puts in only the user's own Latin, nothing new is stored. | `final.engineCache` is `[]` after every committing scenario (`ty-commit-clears`: pick, keep, mark) and after a delete to empty (`ty-delete-to-empty`, `ty-delete-then-clear`, `ty-t2-*`); e2e "new engine: commit / hide during #1, k = 1" |
| SEC-3. Page hidden: `EngineClient` sends `forget` (`client.ts:94-96`, `FORGET_WHEN_HIDDEN` in `settings.ts:36-41`); the engine's caches are emptied and keep nothing until the next `update` (owner: "Yes, clear when hidden"). The Latin, the session's buffer and the composer's queue stay: typing goes on. | `ty-hidden`, `ty-hidden-during-quick` (cache `[]` though the #1 and top-5 finished after it); e2e cache size 0 after hidden |
| SEC-4. Across the worker boundary (§1.4) only the Latin buffer goes to the worker, and only the Latin it belongs to plus suggestions come back; no typed text goes anywhere else (hard rule 1). | review; e2e and parity block foreign requests |
| SEC-5. Typed text lives only in memory: the composer's `committed`, `buffer`, `live`, `top5`, queue; the session's buffer and shown list; the engine's caches (SEC-2, SEC-3). Never persisted. | review, e2e storage check ("layouts") |
| SEC-6. Neither file touches the DOM, storage, the network or `eval`; the composer uses no timers and no `MessageChannel` (it is driven by calls and promises only); the session's only timers are the top-5 pause and `macrotask()`. Typed text reaches the page only through the view's `textContent` (V-8). | review, `grep`; the fixture's harness runs both files without a DOM |

Password fields (hard rule 2) do not occur here: the playground's only field is its own Sing field.

---

## 4. Quirks kept vs improvements

E3b was a parity rewrite: every quirk below stayed (as ENGINE decision 5), so the fixture passed unchanged. Each fix later is its own change with the owner's yes and a fixture update; K-1, K-7 and K-11 were fixed that way on 2026-12-09 (T1, T2).

| Kept for parity (odd but pinned) | Rule | Scenario |
|---|---|---|
| ~~K-1. A waiting commit answered with `''` loses its Latin (engine switch or a lost worker while it waits; a mark while the new engine loads, because `ready` stays true; the commit's own #1 failing)~~ **Fixed 2026-12-09 (T1, R-18):** the Latin goes in as typed | H-6, M-3, R-18 | `ty-restart-waiting`, `ty-restart-type-mark`, `ty-error-update` |
| K-2. An engine error from other work aborts a waiting commit into Latin as typed, although the worker would have answered it | H-6 | `ty-error-while-waiting` |
| K-3. Work shorter than 8 ms is never cancelled: when keys come faster than the engine, the #1 of each text still current when its task starts is computed and posted (the page ignores it) | Q-3 | `ty-type-fast` |
| K-4. `setReady()` sends the Latin again although the worker got it during the warm-up: a second #1 for the same text | R-15 | `ty-before-ready` |
| K-5. A mark before the model is ready commits the Latin as typed instead of waiting for the model | R-6 | `ty-before-ready` |
| K-6. "Keep as typed" inserts the Latin untrimmed; the chip shows it trimmed | R-10 | `ty-keep` |
| ~~K-7. Latin deleted to empty is not a commit, and because `''` was the last Latin sent, nothing after it (a typed space or mark, Clear) sends `commit` either: the engine's caches keep its chunks until Latin is typed and committed again or the page is hidden~~ **Fixed 2026-12-09 (T2, R-19):** the delete to empty sends `commit`, the cache is `[]` at once | R-1, R-19, H-4, R-12 | `ty-delete-to-empty`, `ty-delete-then-clear` |
| K-8. After a pause the #1 changes from the greedy #1 to the top-5 #1 (`live` follows the last event) | R-3 | `ty-type-pause` (ENGINE L-1) |
| K-9. A blank Latin (a tab) commits nothing before its mark | R-5 | `ty-blank-buffer` (ENGINE I-5) |
| K-10. Enter with Latin typed commits without a newline | R-7 | `ty-enter` (ENGINE I-8) |
| ~~K-11. A `''` #1 counts as a #1: a mark then puts in only the mark and the Latin is lost, whether the page has it on screen (R-4) or it is still on its way and the worker answers from its shown list (W-6)~~ **Fixed 2026-12-09 (T1, R-18):** the Latin as typed, then the mark | R-4, W-6, R-18 | `ty-empty-first`, `ty-empty-first-in-flight` |

| Improvement | When | Changes behaviour? | Measured by |
|---|---|---|---|
| Our own code, our own header, model credit kept | E3b | no | the fixture (`--gate all`), review |
| Fix K-1 and K-11 (owner question 1) | **done 2026-12-09** (T1, R-18) | yes: the Latin goes in as typed instead of being lost | 5 scenarios changed, 9 new `ty-t1-*`; e2e |
| Fix K-7 (owner question 2) | **done 2026-12-09** (T2, R-19) | yes: `commit` instead of `update ''`, the caches empty sooner | 4 scenarios changed, 6 new `ty-t2-*` + `ty-ime-compose`, `ty-basic-delete`; `docs/BENCHMARKS.md` 2026-12-09: per key unchanged; typing the same text again right after deleting it: #1 p50 about +10 ms (its cache entry is gone, as intended) |
| No second send at `setReady()` (K-4) | later, if ever | only work saved | `/bench web` UI path |

---

## 5. Commands

| Command | What |
|---|---|
| `node web/scripts/typing-golden.mjs --check` | Replays the fixture's own 78 scenarios on `web/src/engine/typing-session.ts` and `web/src/ui/sing-composer.ts` (made from the old `session.ts` / `composer.ts`, deleted in E3b; Node + Vite's module loader, about 0.2 s, no browser, no model); table on stdout, fresh results in `web/out/typing-golden-check.json`; exit 1 on a difference |
| `… --check --gate outcome` | Gates only the drawn states (without times) and the end state; every other difference is listed (diagnostic) |
| `… --check --only ty-pick,ty-clear` | Only these scenarios |
| `node web/scripts/typing-golden.mjs` | Rebuilds the fixture from today's code (only for an intended change with the owner's yes, with a reviewed diff; §6) |
| `npm run e2e`, `npm run parity`, `npm run build` (in `web/`) | The page, end to end, unchanged scripts |
| `node web/scripts/engine-golden.mjs --check` | The engine fixture (its `live` section runs the session through the worker) |
| `node web/scripts/bench-typing.mjs --no-build --rounds 3` | Main-thread cost per key (the composer is in that path): handlers and key to frame, p50 / p95 |

## 6. Tests the rewrite must pass

**Fixture:** `web/test/typing-golden.json` (data; our own, made from today's code; credit row in `docs/ATTRIBUTION.md`). **Generator / runner:** `web/scripts/typing-golden.mjs`.

Why a fixture and not a list of new e2e steps: the two files are logic behind a small interface (§1.2, §1.3), so today's behaviour can be recorded **now**, before anyone replaces it, exactly and without a browser or the model; the race paths (a commit waiting while the engine fails, restarts or changes settings, the page hidden mid-#1, late events, held-back Latin) cannot be timed reliably in a browser; and the implementer cannot read the old files, so a recording of their behaviour is the only exact oracle. What the fixture cannot see (the real DOM, keys, caret, `execCommand`, the worker in a browser) stays with the e2e steps below, which already cover it.

How a scenario runs: the real `Composer` and `TypingSession`, wired like `EngineClient` and the engine worker (a copy of their message handling in the generator), on a scripted fake engine and a virtual clock with two threads: page events run at their time; worker messages, timers and yields wait while the worker is inside a decoder step (2 ms each). The fake engine answers `Q[text]` as #1 after 1 + min(code points, 20) steps and `A[text]`…`E[text]` (k of them) as top-k after 3× that; `~` in a text gives no top-k, `=` makes the #1 `''`, `%` makes the engine fail at its last step. A trace records every action, every message both ways (request ids aside), every engine call and how it ended, every distinct state drawn (with `ms` and which top-5 object it is), and the end state with the fake engine's cache of typed text. The harness loads the two files first, then replaces the global `setTimeout`, `clearTimeout`, `MessageChannel` and `performance` with its virtual clock: a rewrite must look them up when it uses them and use no other clock (Q-6).

| Gate | Must hold |
|---|---|
| G-typing | `node web/scripts/typing-golden.mjs --check` (`--gate all`): all 78 scenarios identical in every event |
| G-glue | `npm run e2e` and `npm run parity` PASS, unchanged scripts |
| G-engine | `node web/scripts/engine-golden.mjs --check` PASS (385 cases; `live` 33 drive the session through the worker protocol) |
| G-build | `npm run build` with no new warnings; `node web/scripts/bench-typing.mjs` before / after, row in `docs/BENCHMARKS.md` (hard rule 5: the composer is on the key path) |

What pins which rules:

| Rules | Typing fixture (78 scenarios, 3512 events) | Existing e2e steps (`web/scripts/e2e.mjs`) | Engine fixture |
|---|---|---|---|
| Q-1 to Q-6 | `ty-type-fast`, `ty-commit-during-top5`, `ty-settings-during-top5`, `ty-hidden-during-quick`, `ty-late-events`, `ty-error-*` | — | `live` (fresh session per case) |
| W-1 to W-10 | `ty-type-pause`, `ty-greedy-only`, `ty-top5-delay-0`, `ty-kv-*`, `ty-top5-empty`, `ty-mark-in-flight`, `ty-back-to-shown`, `ty-empty-first-in-flight`, `ty-settings*`, `ty-tab-enter` (blank `update` -> `idle`) | "type nh tv psar", "greedy only", "settings: beam 3, chunk 4" | `live`: #1, top-5 after the pause, `commitBest`, `idle` |
| M-1 to M-9 | all (every drawn state); `ty-stale-top5`, `ty-pick-stale`, `ty-keep-busy`, `ty-tab-enter` | "tap candidate", "keyboard rules" | — |
| R-1 to R-19 | one or more `ty-*` each (the scenario's `rules` field) | "keyboard rules", "copy", "paste", "failed load + Retry", "keyboard tap" | `ime` (the same rules as a procedure, ENGINE I-1 to I-7) |
| H-1 to H-7 | `ty-marks-queued`, `ty-type-on-after-mark`, `ty-*-busy`, `ty-restart-*`, `ty-error-*`, `ty-failed-while-waiting` | "keyboard rules" (fast commit, typing on after a mark) | — |
| V-1 to V-11 (context) | through the actions the generator copies from `typing.ts` | "keyboard tap", "layouts", "emoji panel", "desktop keys", "layout keys (Windows)", "layout keys (Mac)" | — |
| SEC-1 to SEC-6 | `final.engineCache` after commits, after hidden, and after a delete to empty (`ty-delete-then-clear`, `ty-t2-*`) | "layouts" (storage), "new engine: commit / hide during #1, k = 1" (cache 0) | — |

New e2e steps: none needed. The keyboard lane owns `e2e.mjs`; if a browser-level check of a race is wanted later (a mark during an engine switch), it is theirs to add.

The fixture is frozen at today's code (`meta.sources` holds the SHA-256 of the two files). After E3b starts it is not rebuilt; a later intended change (§4 fixes) is a rebuild from the new code with the owner's yes, a reviewed diff of the changed scenarios, and a note here. Determinism: same sources -> same bytes (two runs on 2026-12-02 compared with `cmp`: identical; again on 2026-12-09).

**Rebuild 2026-12-09 (T1, T2; owner yes, PLAN T1 / T2):** the 58 scenarios keep their ids, steps and order. 49 are byte-identical. 9 changed, exactly the intended ones, with their `about` text: T1 (R-18) `ty-error-update`, `ty-restart-waiting`, `ty-restart-type-mark`, `ty-empty-first`, `ty-empty-first-in-flight` (the Latin as typed instead of only the mark); T2 (R-19) `ty-delete-to-empty`, `ty-stale-top5`, `ty-late-events`, `ty-delete-then-clear` (`update ''` -> `commit`, cache `[]`). 17 new at the end: `ty-t1-*` (9), `ty-t2-*` (6), `ty-ime-compose`, `ty-basic-delete`. Engine fixture unchanged.

**Added 2026-12-09 (no code change, `meta.sources` unchanged):** 3 scenarios at the end that run T1 and T2 with no top-5 pause (`top5DelayMs` 0, the site's default since `1f1096f`): `ty-kv-t1-mark` (a #1 that is "" and an empty top-5, then a mark: the Latin as typed), `ty-kv-t2-delete-retype`, `ty-kv-t2-delete-during-top5` (the commit cancels the running top-5, caches `[]`). The 75 before them are byte-identical (only the last one's line gained its comma); same bytes on a second run (`cmp`).

---

## 7. Clean-room note (for E3b)

The E3b-2 implementer is the `engine-build` session, which did E3 and so has seen parts of the two files. Its known exposure, for the E3b-2 reviewer to check against (the new files may share with the old ones only what this file specifies and this list):

| File | Seen in E3 |
|---|---|
| `engine/session.ts` | The doc header (`:1-11`); the import lines it edited (`:12-14`); the exported names and signatures (IF-1 to IF-9); the 7-line `macrotask` helper (`:42-48`; Q-2 specifies the same `MessageChannel` round trip); one top-5 timer line (`:107`) |
| `ui/composer.ts` | `:20-24`: the end of the doc header and the import lines it edited (`:23-24`) |

From now on, for the E3b-2 implementer as for anyone else:

| The implementer may read | Must not open |
|---|---|
| This file, `docs/ENGINE.md`, `docs/SECURITY.md`, `docs/PLAN.md`, `docs/KEYBOARD.md`, `docs/BENCHMARKS.md` | `web/src/engine/session.ts`, `web/src/ui/composer.ts` (also through `git log -p`, `git show`, `git diff`, blame or old branches) |
| The callers, as E3 leaves them: `ui/typing.ts`, `ui/onscreen.ts`, `ui/app.ts`, `keyboard/**`, `engine/client.ts`, `engine/protocol.ts`, `engine/settings.ts`, `engine/stats.ts`, `engine/index.ts`, `engine2/**` (our own engine and worker) | `android/` (all of it, `AkkharaIME.kt` above all) |
| `web/test/typing-golden.json`, `web/scripts/typing-golden.mjs` (test data and harness: their bridge copies `client.ts` and the worker, not the two files), the engine fixture and its generator, `web/scripts/*.mjs` | The five deleted port files in git history (`engine/tokenizer.ts`, `model.ts`, `live.ts`, `ime.ts`, `kt.ts`); all of `tools/model/` code; `web/parity/fake_reference.py` |
| | The `Learned from` column's targets in this file, and those in `docs/ENGINE.md` that point into the two files: they are for the reviewer |

Before deleting anything, run `node web/scripts/typing-golden.mjs --check` on E3's versions of the two files (only their imports changed): it must PASS, so a later difference is the rewrite's. Then replace the two files without reading them: delete them (`git rm web/src/engine/session.ts web/src/ui/composer.ts`), then write the new ones. When the spec is unclear: ask the lead (who asks the owner), never peek. The new files carry our own header (no "ported from") and add no third-party code without a `docs/ATTRIBUTION.md` row first (hard rule 6). Run G-typing early and often: it says which event differs first.

---

## 8. Owner questions

| # | Question | Lead's default |
|---|---|---|
| 1 | K-1 and K-11: a commit loses its Latin when its #1 is `''` (the worker answers `''` after an engine switch, during a reload or when the commit's own #1 fails; or a `''` #1 is on screen). Fix it after E3b, so the Latin goes in as typed? | Yes, after E3b, as its own change: `''` for non-blank Latin -> the Latin as typed; the K-1 and K-11 scenarios change. **Owner: yes (PLAN T1). Done 2026-12-09: R-18.** |
| 2 | K-7: Latin deleted to empty leaves its chunks in the engine's caches, even after a later Clear, until Latin is typed and committed again or the page is hidden. Clear them when the Latin becomes empty? | Yes, after E3b: send `commit` when the Latin becomes empty by deletion (one message; `ty-delete-to-empty` and `ty-delete-then-clear` change). **Owner: yes, after E3b (PLAN T2). Done 2026-12-09: R-19.** |
| 3 | E3b keeps every other quirk of §4 (parity, like ENGINE decision 5)? | Yes |
