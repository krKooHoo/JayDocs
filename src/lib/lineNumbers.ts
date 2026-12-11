import { useSyncExternalStore } from 'react'
import { Compartment, type EditorState, type Extension } from '@codemirror/state'
import { EditorView, GutterMarker, gutter, highlightActiveLineGutter, lineNumberWidgetMarker, lineNumbers, type BlockInfo } from '@codemirror/view'

/**
 * 편집기 줄 번호 (DESIGN §69) — 끔(기본) → 번호 → 번호 + 커서 줄과의 거리(`19 0` · `20 1`, 커서 줄이 0).
 * 모든 CodeMirror 편집기(.md 소스 · 하이브리드 · 분할, .txt, .json), Vim 을 꺼도 쓴다. 앱 전체에 하나, 이 브라우저에 남긴다
 * (`jaydocs.lineNumbers`). 화면에만 그린다 — 파일은 그대로 (원칙 7).
 *
 * - 켜고 끄기: 팔레트 "줄 번호 보이기 바꾸기" 하나가 세 상태를 돈다. Vim 의 `:set nu / nonu / rnu / nornu` 도 같다(`lib/vim/gutter.ts`).
 * - 열린 편집기 전부를 `lineNumbersComp` 로 reconfigure — `MarkdownPane` 이 `onLineNumbers` 를 구독한다.
 * - 거리는 **실제 줄 수**다. 하이브리드의 블록 위젯(표 · Mermaid)이 여러 줄을 가려도 위젯 첫 줄의 번호 · 거리를 그 옆에 적는다.
 */
export type LineNumbersMode = 'off' | 'abs' | 'rel'

const KEY = 'jaydocs.lineNumbers'
let mode: LineNumbersMode | null = null
const listeners = new Set<() => void>()

export function lineNumbersMode(): LineNumbersMode {
  if (mode === null) {
    try {
      const v = localStorage.getItem(KEY)
      mode = v === 'abs' || v === 'rel' ? v : 'off'
    } catch { mode = 'off' }
  }
  return mode
}

export function setLineNumbersMode(next: LineNumbersMode): LineNumbersMode {
  if (next === lineNumbersMode()) return next
  mode = next
  try { localStorage.setItem(KEY, next) } catch { /* 저장 못 해도 이 창에서는 된다 */ }
  for (const l of listeners) l()
  return next
}

export function nextLineNumbersMode(m: LineNumbersMode = lineNumbersMode()): LineNumbersMode {
  return m === 'off' ? 'abs' : m === 'abs' ? 'rel' : 'off'
}

export function cycleLineNumbers(): LineNumbersMode {
  return setLineNumbersMode(nextLineNumbersMode())
}

export function onLineNumbers(l: () => void): () => void {
  listeners.add(l)
  return () => { listeners.delete(l) }
}

export function useLineNumbersMode(): LineNumbersMode {
  return useSyncExternalStore(onLineNumbers, lineNumbersMode)
}

const NEXT_LABEL: Record<LineNumbersMode, string> = { off: '끄기', abs: '번호', rel: '번호 + 커서와의 거리' }

/** 팔레트 명령 이름 — 누르면 되는 다음 상태를 보인다 */
export function lineNumbersCommandLabel(m: LineNumbersMode = lineNumbersMode()): string {
  return `줄 번호 보이기 바꾸기 → ${NEXT_LABEL[nextLineNumbersMode(m)]}`
}

// ---- Vim 의 `:set` 이 보는 두 옵션. 앱의 상태는 셋뿐이라(번호 없이 거리만은 없다) 이렇게 옮긴다
export type VimNumberOption = 'number' | 'relativenumber'

/** `:set nu` 켜기 · `:set nonu` 모두 끄기 · `:set rnu` 번호 + 거리 · `:set nornu` 거리만 끄기 */
export function applyVimNumberOption(m: LineNumbersMode, option: VimNumberOption, value: boolean): LineNumbersMode {
  if (option === 'number') return value ? (m === 'off' ? 'abs' : m) : 'off'
  return value ? 'rel' : m === 'rel' ? 'abs' : m
}

export function vimNumberOption(m: LineNumbersMode, option: VimNumberOption): boolean {
  return option === 'number' ? m !== 'off' : m === 'rel'
}

// ---- 편집기
export function relativeDistance(line: number, cursorLine: number): number {
  return Math.abs(line - cursorLine)
}

export const cursorLineOf = (state: EditorState) => state.doc.lineAt(state.selection.main.head).number

/** 거터의 숫자 하나 — 글이 같으면 DOM 을 다시 만들지 않는다 */
class NumberText extends GutterMarker {
  constructor(readonly text: string) { super() }
  eq(other: GutterMarker) { return other instanceof NumberText && other.text === this.text }
  toDOM() { return document.createTextNode(this.text) }
}

/**
 * 블록 위젯 옆의 번호 — 위젯이 가린 첫 줄. 줄 사이에 끼운 위젯(그림)은 가린 글이 없어(length 0) 번호가 없다.
 * CodeMirror 기본 줄 번호는 위젯 옆을 비워 둔다
 */
const widgetNumbers = lineNumberWidgetMarker.of((view: EditorView, _widget, block: BlockInfo) => (
  block.length ? new NumberText(String(view.state.doc.lineAt(block.from).number)) : null
))

const distanceAt = (view: EditorView, pos: number) => new NumberText(String(relativeDistance(view.state.doc.lineAt(pos).number, cursorLineOf(view.state))))

/** 커서 줄과의 거리 칸. 커서 줄이 바뀔 때만 다시 그리고(`lineMarkerChange`), CodeMirror 는 보이는 줄만 그린다 */
const relativeGutter = gutter({
  class: 'cm-relNumbers',
  lineMarker: (view, line) => distanceAt(view, line.from),
  widgetMarker: (view, _widget, block) => (block.length ? distanceAt(view, block.from) : null),
  lineMarkerChange: (u) => u.selectionSet && cursorLineOf(u.startState) !== cursorLineOf(u.state),
  // 폭은 줄 수의 자릿수 — 스크롤 · 커서 이동 때 칸이 흔들리지 않게
  initialSpacer: (view) => new NumberText('9'.repeat(String(view.state.doc.lines).length)),
  updateSpacer: (spacer, u) => {
    const text = '9'.repeat(String(u.state.doc.lines).length)
    return spacer instanceof NumberText && spacer.text === text ? spacer : new NumberText(text)
  },
})

const numberTheme = EditorView.theme({
  '.cm-lineNumbers .cm-gutterElement': { padding: '0 4px 0 12px', fontVariantNumeric: 'tabular-nums' },
  '.cm-relNumbers .cm-gutterElement': { padding: '0 4px 0 4px', textAlign: 'right', fontVariantNumeric: 'tabular-nums' },
  '.cm-activeLineGutter': { backgroundColor: 'var(--active-line)', color: 'var(--fg)' },
})

export function lineNumbersExtension(m: LineNumbersMode = lineNumbersMode()): Extension {
  if (m === 'off') return []
  return [lineNumbers(), widgetNumbers, m === 'rel' ? relativeGutter : [], highlightActiveLineGutter(), numberTheme]
}

/** 편집기에 줄 번호를 넣고 빼는 칸 — 편집기마다 하나(`baseExtensions`, Vim 칸 다음 — 마크 칸이 번호 왼쪽에 온다) */
export const lineNumbersComp = new Compartment()

/** 테스트용 — 모듈 상태를 처음으로 */
export function _resetLineNumbersForTest() {
  mode = null
  listeners.clear()
}
