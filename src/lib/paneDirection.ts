/**
 * 방향으로 창 옮기기 (DESIGN §70) — 화면 자리(rect)로 그쪽에서 가장 가까운 창을 고른다.
 * 순수 계산만 — 자리를 DOM 에서 읽고 포커스를 옮기는 것은 `Workbench`(팔레트 "포커스: 왼쪽 창" …, Vim 의 `Ctrl-w h` …).
 *
 * - 그쪽에 있는 창만 본다: 오른쪽이면 왼쪽 끝이 지금 창의 오른쪽 끝 이후 (나누는 막대 몇 px 은 봐준다).
 * - 먼저 옆 축으로 겹치는 창(오른쪽이면 위아래로 겹친다) — 바로 이웃. 그다음 거리가 가까운 것,
 *   같으면 `prefer`(앞에 쓰던 창), 그다음 옆 축의 가운데가 가까운 것.
 */
export type PaneDir = 'left' | 'right' | 'up' | 'down'

export interface PaneBox {
  id: string
  left: number
  top: number
  right: number
  bottom: number
}

/** 나누는 막대 · 반올림으로 생기는 틈 */
const SLOP = 4

interface Pick {
  id: string
  overlap: boolean
  gap: number
  pref: boolean
  off: number
}

function better(a: Pick, b: Pick): boolean {
  if (a.overlap !== b.overlap) return a.overlap
  if (Math.abs(a.gap - b.gap) > SLOP) return a.gap < b.gap
  if (a.pref !== b.pref) return a.pref
  return a.off < b.off
}

/** `from` 에서 `dir` 쪽으로 가장 가까운 창의 id. 그쪽에 창이 없으면 null */
export function paneInDirection(from: PaneBox, panes: readonly PaneBox[], dir: PaneDir, prefer?: string | null): string | null {
  const horiz = dir === 'left' || dir === 'right'
  let best: Pick | null = null
  for (const p of panes) {
    if (p.id === from.id) continue
    const gap = dir === 'right' ? p.left - from.right : dir === 'left' ? from.left - p.right : dir === 'down' ? p.top - from.bottom : from.top - p.bottom
    if (gap < -SLOP) continue
    const overlap = horiz ? Math.min(p.bottom, from.bottom) - Math.max(p.top, from.top) : Math.min(p.right, from.right) - Math.max(p.left, from.left)
    const off = horiz ? Math.abs(p.top + p.bottom - from.top - from.bottom) / 2 : Math.abs(p.left + p.right - from.left - from.right) / 2
    const c: Pick = { id: p.id, overlap: overlap > SLOP, gap: Math.max(0, gap), pref: !!prefer && p.id === prefer, off }
    if (!best || better(c, best)) best = c
  }
  return best?.id ?? null
}
