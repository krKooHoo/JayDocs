import { EditorView } from '@codemirror/view'
import { isMarkdownPath } from '../cm'
import { openPath, requestLine } from '../nav'
import { noteLineJump } from '../navHistory'
import { dismissNotice, notify } from '../notices'
import { noteLinkArrival } from '../vim/jumpList'
import { findHeading, type LinkTarget } from './links'
import { outlineOf } from './outline'

/** 링크 따라가기 (DESIGN §72) — 팔레트 · 맥락 메뉴 · Vim `gf` · 미리보기의 링크가 모두 여기로 온다 */
export interface FollowOptions {
  /** 링크가 든 편집기 — 같은 문서가 두 창에 열려 있으면 이 창만 움직인다 */
  view?: EditorView | null
  /** 주면 오른쪽 창에 연다 — 연 탭의 id 를 돌려주면 `#제목` 은 그 탭의 편집기만 받는다 */
  side?: (path: string) => string | undefined | void
}

export function followLink(link: LinkTarget, o: FollowOptions = {}) {
  if (link.kind === 'web') { window.open(link.url, '_blank', 'noopener,noreferrer'); return }
  const view = o.view ?? undefined
  // 제목은 마크다운에만 있다 — 편집기가 아직 없으면 켜질 때 받는다 (lib/nav)
  const to = link.anchor && isMarkdownPath(link.path) ? { line: 1, anchor: link.anchor } : null
  if (link.kind === 'doc') noteLinkArrival(link.path)
  if (o.side) {
    // 오른쪽 창: 탭을 먼저 열고 그 탭에만 보낸다 (DESIGN §74) — 같은 문서가 다른 창 · 뒤쪽 탭에 떠 있으면 그쪽이 받아 버렸다.
    // 탭 id 를 모르면(묶음이 없어 보통 열기로 갔다) 이 창만 뺀다
    const tab = o.side(link.path) || undefined
    if (to) requestLine(link.path, tab ? { ...to, tab } : { ...to, except: view })
    return
  }
  // 같은 문서 안: 이 창만 움직이고 뒤로 · 앞으로에 적는다. 다른 문서는 문서가 바뀌며 적힌다
  if (to) requestLine(link.path, link.kind === 'anchor' ? { ...to, only: view, record: true } : to)
  if (link.kind === 'doc') openPath(link.path, undefined, true)
}

/** 편집기에서 그 `#제목` 으로 — 목차처럼 제목을 맨 위로. 못 찾으면 알리고 그대로 둔다 */
export function jumpToHeading(view: EditorView, path: string, anchor: string, record: boolean): boolean {
  const items = outlineOf(view.state, 500)
  const i = findHeading(items.map((h) => h.text), anchor)
  if (i < 0) { notify(`제목을 찾지 못했습니다: #${anchor}`, { key: 'link' }); return false }
  dismissNotice('link')
  const len = view.state.doc.length
  const at = Math.min(items[i].textFrom, len)
  if (record) noteLineJump(path, view.state.doc.lineAt(at).number, view.state.doc.lineAt(view.state.selection.main.head).number)
  view.dispatch({ selection: { anchor: at } })
  // 스크롤은 한 박자 뒤에 — Vim 은 키 하나를 다 처리하고 커서를 "가까운 쪽"으로 끌어와, 같이 보낸 "맨 위"를 덮는다
  window.setTimeout(() => {
    if (view.dom.isConnected) view.dispatch({ effects: EditorView.scrollIntoView(Math.min(items[i].from, view.state.doc.length), { y: 'start', yMargin: 4 }) })
  }, 0)
  return true
}

/** 스크롤되는 가장 가까운 조상 안에서만 올린다 — `scrollIntoView` 는 숨긴 바깥 상자까지 민다 */
export function scrollWithin(el: HTMLElement) {
  for (let p = el.parentElement; p; p = p.parentElement) {
    const o = getComputedStyle(p).overflowY
    if ((o === 'auto' || o === 'scroll') && p.scrollHeight > p.clientHeight) {
      p.scrollTop += el.getBoundingClientRect().top - p.getBoundingClientRect().top - 4
      return
    }
  }
}

/** 렌더한 글(미리보기 · 훑어보기)에서 그 제목으로 */
export function scrollToRenderedHeading(root: ParentNode, anchor: string): boolean {
  const hs = [...root.querySelectorAll<HTMLElement>('h1, h2, h3, h4, h5, h6')]
  const i = findHeading(hs.map((h) => h.textContent ?? ''), anchor)
  if (i < 0) return false
  scrollWithin(hs[i])
  return true
}

/** 막 연 문서의 미리보기는 조금 뒤에 그려진다 — 몇 번 다시 본다 */
export function scrollPreviewSoon(pane: HTMLElement | null, anchor: string, tries = 8) {
  const preview = pane?.querySelector<HTMLElement>('.preview')
  if (preview && scrollToRenderedHeading(preview, anchor)) return
  if (tries > 0 && pane?.isConnected) window.setTimeout(() => scrollPreviewSoon(pane, anchor, tries - 1), 60)
}
