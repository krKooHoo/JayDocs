# upstream 이슈 초안 — replit/codemirror-vim: `.` · 매크로가 입력기 조합의 중간 글자를 되풀이한다

> 아직 보내지 않았다(2026-12-11). 보낼 곳: https://github.com/replit/codemirror-vim/issues — 본문은 아래 `---` 부터.
> 우리 쪽 패치: `patches/@replit+codemirror-vim+6.4.0.patch` · `patches/@replit+codemirror-vim-core+0.1.0.patch`, 시험: `src/lib/vim/ime.test.ts`, 결정: DESIGN §68 R2.
> PR 로 보낼 때는 원 리포의 어댑터 소스(우리 패치는 빌드된 `dist/` 를 고쳤다 — 원 소스 경로는 리포에서 확인)와 `packages/codemirror-vim-core/vim.js`(core 의 package.json 이 적은 자리)에 같은 내용을 넣고, 패키지에 든 시험(`test/vim_test.js`)에 아래 재현을 더한다.

---

**Title:** `.` and macros replay every intermediate step of an IME composition (Korean: `나는` → `ㄴ나난나느는`)

**Versions:** `@replit/codemirror-vim` 6.4.0, `@replit/codemirror-vim-core` 0.1.0, `@codemirror/view` 6.43. Chrome / Edge on Windows with the Microsoft Korean IME (2-set). The same should happen with any IME that rewrites the text it is composing.

**Steps**

1. Normal mode, press `i`.
2. With the Korean IME, type `나는` (keys `s k s m s`), then `<Esc>`.
3. Move somewhere and press `.`.

**Expected:** `나는` is inserted.
**Actual:** `ㄴ나난나느는` is inserted. Recording a macro (`qa` … `q`, then `@a`) and the `".` register give the same text.

**Cause**

While composing, the IME rewrites the characters it has already inserted: `ㄴ` → `나` → `난` → `나느` → `나는`. CodeMirror 6 reads each step as a change that *replaces* the text before the cursor (user event `input.type.compose`).

- The adapter's `CodeMirror.onChange` turns each change into `{ text }` only. The replaced range is lost.
- The core's `onChange` (insert mode recorder) pushes every `text` to `lastInsertModeChanges.changes`, so the record becomes `['ㄴ', '나', '난', '나느', '는']`, and `repeatInsertModeChanges` inserts all of them.

A complication: the adapter labels vim's *own* edits `input.type.compose` too (`dispatchChange`, to group them in undo history), and some of them run outside a vim operation (e.g. removing the pending char of an insert-mode mapping like `imap jk <Esc>`, which is followed by `changes.pop()`). So the user event alone cannot tell an IME composition from vim's own edit.

**Proposed fix** (we ship it with patch-package; happy to open a PR)

- Adapter, `dispatchChange`: set a flag on the `CodeMirror` instance while dispatching (`cm.$dispatchingChange`).
- Adapter, `onChange`: when the update is not vim's own (`!this.$dispatchingChange`) and all doc-changing transactions are `input.type.compose`, give each change `origin: '*compose'` (the origin CodeMirror 5 uses for compositions). When the start selection is a cursor and the change's replaced range ends at it, also pass `removed` (the replaced text, as lines — same shape as CodeMirror 5's change objects).
- Core, `onChange`: accept `origin == '*compose'` like `+input`. When such a change has `removed`, record the removal before the new text: drop the removed characters from the end of the recorded text when they are there (the usual case — the IME rewriting what it just inserted, so the record stays `['나', '는']` and `".` is `나는`), and record `Backspace` (`InsertModeKey`) for whatever was not recorded (e.g. an IME re-composing a character that existed before insert mode started).

Nothing changes for changes that are not compositions, for compositions over a selection (no `removed`), or for CodeMirror 5 compositions without removed text.

**Test** (headless, no DOM: a real `EditorState` behind a stub view, dispatching what CodeMirror 6 produces for a composition)

```js
// in insert mode, the IME types 나는:
compose(0, 'ㄴ')   // insert at cursor, userEvent 'input.type.compose.start'
compose(1, '나')   // replace the char before the cursor, userEvent 'input.type.compose'
compose(1, '난')
compose(1, '나느')
compose(1, '는')
// <Esc> then `.`  → inserts '나는' (was 'ㄴ나난나느는')
// qa A … <Esc> q, then @a → appends '나는'
// imap jk <Esc>: i a j k then `.` → 'aa' (vim's own edit is not taken for a composition)
```

**Related (separate issues, worked around outside the package)**

- With the Windows Korean IME, Normal-mode keys arrive as `keydown` `key: 'Process'`, then the plugin passes the composed jamo to `handleKey({ key })` without `code`, so `vimKeyFromEvent`'s non-ASCII → `e.code` fallback never runs and the key is dropped. Passing the `code` / `shiftKey` of the last `Process` keydown fixes it (`ㅓ` → `j`, Shift+`ㅎ` → `G`).
- `<Esc>` pressed while composing in insert mode never reaches vim: CodeMirror ignores key events during composition. Users press it twice.
