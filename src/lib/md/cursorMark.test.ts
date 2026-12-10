import { describe, expect, it } from 'vitest'
import { blockForLine, collectBlocks, cursorMarkOn, pickBlock, toggleCursorMark } from './cursorMark'

/** 분할 보기에서 편집 중인 블록 표시 (DESIGN §66) */

/** 미리보기 루트의 직계 자식 흉내 — `data-line` 만 읽는다 */
const el = (name: string, line?: number | string) => ({ name, getAttribute: (a: string) => (a === 'data-line' && line !== undefined ? String(line) : null) })
const root = (...kids: ReturnType<typeof el>[]) => ({ children: kids })

describe('편집 위치 표시 — 줄 → 블록', () => {
  // 1 # 제목 / 2 (빈 줄) / 3 문단 / 4 문단 이어짐 / 5 (빈 줄) / 6~8 코드 / 9 (빈 줄) / 10~12 표 / 각주 묶음(줄 없음)
  const r = root(el('h1', 1), el('p', 3), el('pre', 6), el('table', 10), el('section'))
  const at = (line: number) => blockForLine(r, line)?.name ?? null

  it('블록이 시작하는 줄 · 안의 줄', () => {
    expect(at(1)).toBe('h1')
    expect(at(3)).toBe('p')
    expect(at(4)).toBe('p')
    expect(at(7)).toBe('pre')
    expect(at(10)).toBe('table')
  })
  it('블록 사이의 빈 줄은 앞 블록', () => {
    expect(at(2)).toBe('h1')
    expect(at(5)).toBe('p')
    expect(at(9)).toBe('pre')
  })
  it('첫 블록 앞이면 없음, 마지막 블록 뒤는 마지막 블록', () => {
    const late = root(el('p', 4), el('ul', 8))
    expect(blockForLine(late, 1)).toBeNull()
    expect(blockForLine(late, 3)).toBeNull()
    expect(blockForLine(late, 500)?.name).toBe('ul')
  })
  it('줄이 없는 조각(각주 묶음 · 줄바꿈)은 건너뛴다', () => {
    expect(at(999)).toBe('table')
    expect(collectBlocks(r).els.map((e) => e.name)).toEqual(['h1', 'p', 'pre', 'table'])
  })
  it('비었거나 이상한 값', () => {
    expect(blockForLine(root(), 3)).toBeNull()
    expect(blockForLine(root(el('p', 'x'), el('ul', 5)), 6)?.name).toBe('ul')
  })
  it('한 번 모은 목록으로 여러 번 찾는다', () => {
    const blocks = collectBlocks(r)
    expect([1, 3, 6, 10].map((n) => pickBlock(blocks, n)?.name)).toEqual(['h1', 'p', 'pre', 'table'])
  })
})

describe('편집 위치 표시 — 설정', () => {
  it('기본 켜짐, 켜고 끄기', () => {
    expect(cursorMarkOn()).toBe(true)
    expect(toggleCursorMark()).toBe(false)
    expect(cursorMarkOn()).toBe(false)
    expect(toggleCursorMark()).toBe(true)
  })
})
