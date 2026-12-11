import { StateEffect, type Extension } from '@codemirror/state'
import { EditorView, GutterMarker, ViewPlugin, gutter, type BlockInfo } from '@codemirror/view'
import { applyVimNumberOption, lineNumbersMode, setLineNumbersMode, vimNumberOption, type VimNumberOption } from '../lineNumbers'
import { countedLineMotion } from './countedLines'

/**
 * Vim 이 켜져 있을 때만 있는 거터 쪽 (DESIGN §69) — 이 모듈은 `lib/vimMode.ts` 의 `buildExtension` 이 부른다.
 * `@replit/codemirror-vim` 은 정적으로 import 하지 않는다(타입만) — 켤 때만 불러온다(§62 V2).
 *
 * - **마크 칸**: 줄 번호 왼쪽에 그 줄의 마크 글자(둘이면 `ab`). `a`–`z` · `A`–`Z` 만 — `<` `>` 같은 것은 Visual 마다 움직여 뺀다.
 *   마크는 `m.getCM(view).state.vim.marks`(북마크)에서 그릴 때마다 읽는다. 명령이 끝날 때(`vim-command-done`) 달라졌으면 다시 그린다.
 *   줄 번호를 꺼도 보인다. 접힌 절 · 블록 위젯이 가린 줄의 마크는 그 블록 옆에 모아 적는다.
 * - **`:set nu / nonu / rnu / nornu`**: 앱의 줄 번호 설정(`lib/lineNumbers.ts`)을 바꾼다.
 */
type VimModule = typeof import('@replit/codemirror-vim')

export interface LineMark { name: string; line: number }
type Findable = { find(): { line: number } | null }

const byName = (a: string, b: string) => a.localeCompare(b)

/** Vim 의 마크 → [글자, 줄 번호(1부터)] — 글자 마크만, 지워진 자리(find 가 null)는 뺀다 */
export function readMarks(marks: Record<string, Findable | undefined> | undefined): LineMark[] {
  const out: LineMark[] = []
  for (const [name, mark] of Object.entries(marks ?? {})) {
    if (!/^[a-zA-Z]$/.test(name)) continue
    const pos = mark?.find()
    if (pos) out.push({ name, line: pos.line + 1 })
  }
  return out.sort((a, b) => a.line - b.line || byName(a.name, b.name))
}

/** `first` ~ `last` 줄(한 블록이 차지하는 줄)에 있는 마크 글자 */
export function marksBetween(marks: LineMark[], first: number, last: number): string {
  return marks.filter((m) => m.line >= first && m.line <= last).map((m) => m.name).sort(byName).join('')
}

/** 칸 폭을 정하는 글 — 한 줄에 가장 많은 마크 수만큼, 마크가 없어도 한 글자(`ma` 때 글이 밀리지 않게) */
export function widestMarks(marks: LineMark[]): string {
  const count = new Map<number, number>()
  for (const m of marks) count.set(m.line, (count.get(m.line) ?? 0) + 1)
  return 'm'.repeat(Math.max(1, ...count.values()))
}

class MarkText extends GutterMarker {
  constructor(readonly text: string) { super() }
  eq(other: GutterMarker) { return other instanceof MarkText && other.text === this.text }
  toDOM() { return document.createTextNode(this.text) }
}

/** `:set` 이 앱의 줄 번호 설정을 읽고 쓰게 — Vim 의 set 은 값이 undefined 면 읽기다 */
export function defineLineNumberOptions(m: VimModule) {
  const options: [VimNumberOption, string][] = [['number', 'nu'], ['relativenumber', 'rnu']]
  for (const [name, alias] of options) {
    m.Vim.defineOption(name, false, 'boolean', [alias], (value: boolean | undefined) => {
      if (value === undefined) return vimNumberOption(lineNumbersMode(), name)
      setLineNumbersMode(applyVimNumberOption(lineNumbersMode(), name, value))
      return undefined
    })
  }
}

const markTheme = EditorView.theme({
  '.cm-vimMarks .cm-gutterElement': { padding: '0 2px 0 6px', fontFamily: 'var(--mono)', color: 'var(--accent)', whiteSpace: 'nowrap' },
})

/** 마크 칸 — `vim()` 뒤에 둔다(그때 `getCM` 이 있고, 문서가 바뀌면 Vim 이 마크를 옮긴 다음에 그린다) */
function markGutter(m: VimModule): Extension {
  const marksOf = (view: EditorView) => readMarks(m.getCM(view)?.state.vim?.marks)
  const signature = (view: EditorView) => marksOf(view).map((x) => x.name + x.line).join()
  const changed = StateEffect.define<null>()

  const cell = (view: EditorView, block: BlockInfo) => {
    const doc = view.state.doc
    const text = marksBetween(marksOf(view), doc.lineAt(block.from).number, doc.lineAt(Math.min(block.to, doc.length)).number)
    return text ? new MarkText(text) : null
  }

  // `ma` · `:delm` 은 문서도 선택도 바꾸지 않아 편집기가 모른다 — 명령이 끝나면 마크를 견줘 달라졌을 때만 알린다
  const watcher = ViewPlugin.define((view) => {
    const cm = m.getCM(view)
    let drawn = signature(view)
    let queued = false
    let dead = false
    const check = () => {
      if (queued) return
      queued = true
      queueMicrotask(() => {
        queued = false
        if (dead) return
        const now = signature(view)
        if (now === drawn) return
        drawn = now
        view.dispatch({ effects: changed.of(null) })
      })
    }
    cm?.on('vim-command-done', check)
    return {
      update(u) { if (u.docChanged) drawn = signature(u.view) },
      destroy() { dead = true; cm?.off('vim-command-done', check) },
    }
  })

  return [
    watcher,
    gutter({
      class: 'cm-vimMarks',
      lineMarker: (view, line) => cell(view, line),
      widgetMarker: (view, _widget, block) => (block.length ? cell(view, block) : null),
      lineMarkerChange: (u) => u.docChanged || u.transactions.some((tr) => tr.effects.some((e) => e.is(changed))),
      initialSpacer: (view) => new MarkText(widestMarks(marksOf(view))),
      updateSpacer: (spacer, u) => {
        const text = widestMarks(marksOf(u.view))
        return spacer instanceof MarkText && spacer.text === text ? spacer : new MarkText(text)
      },
    }),
    markTheme,
  ]
}

export function vimGutter(m: VimModule): Extension {
  defineLineNumberOptions(m)
  countedLineMotion(m) // `5j` 가 상대 번호와 맞게
  return markGutter(m)
}
