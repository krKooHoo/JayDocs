import { useSyncExternalStore } from 'react'
import { Compartment, StateEffect } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { LINE_ATTR } from './sourceLines'

/**
 * 분할 보기에서 편집 중인 블록 표시 (DESIGN §66) — 마크다운 분할 모드에서 편집기 커서 줄이 든 미리보기의 최상위 블록
 * (문단 · 제목 · 목록 · 코드 · 표 · Mermaid · tsv-view)에 `md-cursor-block` 을 붙인다. 기본 켜짐, 앱 전체에 하나, 이 브라우저에 남긴다.
 *
 * - 블록 찾기는 미리보기의 `data-line`(`rehypeSourceLines`) — 커서 줄 이하에서 가장 큰 `data-line` 을 가진 `.preview-body` 의 직계 자식.
 * - 커서가 움직이면(`selectionSet`) 한 프레임에 한 번 찾는다. DOM 은 클래스 하나만 옮긴다. React 상태로 두지 않는다.
 * - 블록 목록은 미리보기가 다시 그려질 때(직계 자식 · `data-line` 이 바뀔 때)만 다시 모은다.
 * - 스크롤은 하지 않는다 — 표시한 블록이 칸 밖이어도 그대로 둔다(스크롤 맞추기 §56 의 일).
 */
const KEY = 'jaydocs.splitCursorMark'
let on: boolean | null = null
const listeners = new Set<() => void>()

export function cursorMarkOn(): boolean {
  if (on === null) { try { on = localStorage.getItem(KEY) !== '0' } catch { on = true } }
  return on
}

export function toggleCursorMark(): boolean {
  on = !cursorMarkOn()
  try { localStorage.setItem(KEY, on ? '1' : '0') } catch { /* 저장 못 해도 이 창에서는 된다 */ }
  for (const l of listeners) l()
  return on
}

export function onCursorMark(l: () => void): () => void {
  listeners.add(l)
  return () => { listeners.delete(l) }
}

export function useCursorMark(): boolean {
  return useSyncExternalStore(onCursorMark, cursorMarkOn)
}

/** 표시한 블록에 붙는 클래스 */
export const CURSOR_BLOCK_CLASS = 'md-cursor-block'

/** `data-line` 을 읽을 수 있는 요소 — 테스트에서는 가짜 객체로 */
export interface LineEl { getAttribute(name: string): string | null }

/** 미리보기 렌더 하나의 블록 목록 — `lines[i]` 는 `els[i]` 의 원문 줄, 오름차순 */
export interface CursorBlocks<T extends LineEl = Element> { lines: number[]; els: T[] }

/** 루트(`.preview-body`)의 직계 자식 중 `data-line` 이 있는 것을 모은다. 줄이 앞보다 작아지는 것(있을 수 없지만)은 버린다 */
export function collectBlocks<T extends LineEl>(root: { readonly children: ArrayLike<T> }): CursorBlocks<T> {
  const lines: number[] = []
  const els: T[] = []
  const kids = root.children
  for (let i = 0; i < kids.length; i++) {
    const v = kids[i].getAttribute(LINE_ATTR)
    if (v === null) continue
    const n = Number(v)
    if (!Number.isFinite(n) || (lines.length && n < lines[lines.length - 1])) continue
    lines.push(n)
    els.push(kids[i])
  }
  return { lines, els }
}

/** 줄 `line` 이 든 블록 — 그 줄 이하에서 가장 큰 `data-line`. 첫 블록보다 앞이면 null */
export function pickBlock<T extends LineEl>(blocks: CursorBlocks<T>, line: number): T | null {
  const { lines } = blocks
  let lo = 0
  let hi = lines.length - 1
  let found = -1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (lines[mid] <= line) { found = mid; lo = mid + 1 } else hi = mid - 1
  }
  return found < 0 ? null : blocks.els[found]
}

/** 루트의 직계 자식 중 줄 `line` 이 든 블록 (`collectBlocks` + `pickBlock`) */
export function blockForLine<T extends LineEl>(root: { readonly children: ArrayLike<T> }, line: number): T | null {
  return pickBlock(collectBlocks(root), line)
}

/** 편집기마다 하나 — 붙였다 떼기를 되풀이해도 설정에 칸이 쌓이지 않게 */
const comps = new WeakMap<EditorView, Compartment>()

/**
 * 편집기 커서와 미리보기(`.preview`, `data-line` 을 찍고 있어야 한다)를 잇는다. 돌려준 함수로 끊는다(표시도 지운다).
 * 붙이자마자 한 번 표시한다.
 */
export function attachCursorMark(view: EditorView, preview: HTMLElement): () => void {
  const body = preview.querySelector<HTMLElement>(':scope > .preview-body') ?? preview
  let blocks: CursorBlocks | null = null
  let marked: Element | null = null
  let raf = 0
  let alive = true

  const run = () => {
    raf = 0
    if (!alive || !view.dom.isConnected) return
    blocks ??= collectBlocks(body)
    const line = view.state.doc.lineAt(view.state.selection.main.head).number
    const el = pickBlock(blocks, line)
    if (el === marked && (!el || el.classList.contains(CURSOR_BLOCK_CLASS))) return
    marked?.classList.remove(CURSOR_BLOCK_CLASS)
    el?.classList.add(CURSOR_BLOCK_CLASS)
    marked = el
  }
  const schedule = () => { if (!raf && alive) raf = requestAnimationFrame(run) }

  // 커서가 움직이면 — 글을 치는 것도 선택을 옮긴다. 줄 번호가 밀리는 편집은 미리보기가 다시 그려질 때(아래) 맞춘다
  let comp = comps.get(view)
  const listener = EditorView.updateListener.of((u) => { if (u.selectionSet) schedule() })
  if (comp) view.dispatch({ effects: comp.reconfigure(listener) })
  else {
    comp = new Compartment()
    comps.set(view, comp)
    view.dispatch({ effects: StateEffect.appendConfig.of(comp.of(listener)) })
  }

  // 미리보기가 다시 그려지면(디바운스 뒤) 블록 목록을 다시 모은다. React 가 className 을 고쳐 쓰며 표시를 지운 경우도 다시 붙인다
  const mo = new MutationObserver((records) => {
    for (const r of records) {
      if (r.type === 'childList' ? r.target === body : r.attributeName === LINE_ATTR) { blocks = null; break }
    }
    schedule()
  })
  mo.observe(body, { childList: true, subtree: true, attributes: true, attributeFilter: [LINE_ATTR, 'class'] })
  schedule()

  return () => {
    alive = false
    if (raf) cancelAnimationFrame(raf)
    mo.disconnect()
    marked?.classList.remove(CURSOR_BLOCK_CLASS)
    marked = null
    // 편집기가 먼저 없어졌으면(문서를 닫았다) 건드리지 않는다
    if (view.dom.isConnected) view.dispatch({ effects: comp.reconfigure([]) })
  }
}
