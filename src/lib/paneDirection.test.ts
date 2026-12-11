import { describe, expect, it } from 'vitest'
import { paneInDirection, type PaneBox } from './paneDirection'

/** 방향으로 창 옮기기 (DESIGN §70) — 화면 자리로 그쪽의 가장 가까운 창 */

const box = (id: string, left: number, top: number, right: number, bottom: number): PaneBox => ({ id, left, top, right, bottom })

// 트리 | A | B
//          | C   (B 아래에 C — 오른쪽 열을 위아래로 나눔)
const TREE = box('tree', 0, 0, 250, 800)
const A = box('A', 254, 0, 700, 800)
const B = box('B', 704, 0, 1200, 400)
const C = box('C', 704, 404, 1200, 800)
const ALL = [TREE, A, B, C]

describe('paneInDirection', () => {
  it('바로 이웃 — 나누는 막대 몇 px 은 봐준다', () => {
    expect(paneInDirection(A, ALL, 'left')).toBe('tree')
    expect(paneInDirection(B, ALL, 'down')).toBe('C')
    expect(paneInDirection(C, ALL, 'up')).toBe('B')
    expect(paneInDirection(B, ALL, 'left')).toBe('A')
    expect(paneInDirection(C, ALL, 'left')).toBe('A')
  })
  it('그쪽에 창이 없으면 null', () => {
    expect(paneInDirection(B, ALL, 'right')).toBeNull()
    expect(paneInDirection(B, ALL, 'up')).toBeNull()
    expect(paneInDirection(A, ALL, 'down')).toBeNull()
    expect(paneInDirection(TREE, ALL, 'left')).toBeNull()
  })
  it('같은 거리면 앞에 쓰던 창, 그다음 가운데가 가까운 것', () => {
    expect(paneInDirection(A, ALL, 'right', 'C')).toBe('C')
    expect(paneInDirection(A, ALL, 'right', 'B')).toBe('B')
    expect(paneInDirection(A, ALL, 'right')).toBe('B') // 가운데가 A 의 가운데에 조금 더 가깝다
    expect(paneInDirection(A, [TREE, A, box('B', 704, 0, 1200, 300), box('C', 704, 304, 1200, 800)], 'right')).toBe('C')
  })
  it('옆 축으로 겹치는 이웃이 더 가까운 대각선보다 먼저', () => {
    // F 바로 위에 E(조금 떨어짐), 오른쪽 위에 더 가까운 D — 위로 가면 F 와 가로로 겹치는 E 가 먼저
    const E = box('E', 0, 0, 500, 250)
    const D = box('D', 600, 280, 900, 300)
    const F = box('F', 0, 304, 500, 800)
    expect(paneInDirection(F, [E, D, F], 'up')).toBe('E')
  })
  it('트리에서 오른쪽 — 왼쪽 열의 창, 마지막으로 쓰던 창이 먼저', () => {
    const left1 = box('L1', 254, 0, 700, 400)
    const left2 = box('L2', 254, 404, 700, 800)
    const panes = [TREE, left1, left2, B]
    expect(paneInDirection(TREE, panes, 'right', 'L2')).toBe('L2')
    expect(paneInDirection(TREE, panes, 'right', 'B')).toBe('L1') // B 는 더 멀다
  })
})
