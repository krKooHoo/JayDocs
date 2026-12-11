import { describe, expect, it } from 'vitest'
import { JumpList, createJumpLists, linkArrival, noteLinkArrival, type Pos } from './jumpList'

/** Vim 점프 목록의 처음 · 끝 (DESIGN §72) */

const p = (line: number): Pos => ({ line, ch: 0 })

/** 북마크 흉내 — 지우면(`gone`) find 가 null */
function fakeCm() {
  const marks: { pos: Pos | null }[] = []
  return {
    marks,
    setBookmark: (pos: Pos) => {
      const m = { pos: pos as Pos | null, find: () => m.pos, clear: () => {} }
      marks.push(m)
      return m
    },
  }
}

const lines = (...ps: (Pos | null | undefined)[]) => ps.map((x) => x?.line ?? null)

describe('끝 판정', () => {
  it('뛴 적이 없으면 어느 쪽도 갈 곳이 없다', () => {
    const l = new JumpList()
    expect(l.walk(-1)).toBeNull()
    expect(l.walk(1)).toBeNull()
    expect(l.find(-1)).toBeUndefined()
  })

  it('뒤로 가다 처음에서 null, 앞으로 가다 끝에서 null', () => {
    const l = new JumpList()
    const cm = fakeCm()
    l.add(cm, p(1), p(10))
    l.add(cm, p(10), p(20)) // 떠난 자리가 지금 항목과 같으면 또 적지 않는다
    expect(lines(l.walk(-1), l.walk(-1), l.walk(-1))).toEqual([10, 1, null])
    expect(lines(l.walk(1), l.walk(1), l.walk(1))).toEqual([10, 20, null])
  })

  it('횟수는 남은 만큼, 지워진 자리는 건너뛴다', () => {
    const l = new JumpList()
    const cm = fakeCm()
    l.add(cm, p(1), p(10))
    l.add(cm, p(10), p(20))
    cm.marks[1].pos = null // 10줄 자리가 지워졌다
    expect(lines(l.walk(-5))).toEqual([1])
    expect(lines(l.walk(1))).toEqual([20])
  })

  it('새로 뛰면 앞쪽은 버린다', () => {
    const l = new JumpList()
    const cm = fakeCm()
    l.add(cm, p(1), p(10))
    l.walk(-1)
    l.add(cm, p(1), p(30))
    expect(l.walk(1)).toBeNull()
    expect(lines(l.walk(-1))).toEqual([1])
  })

  it("`''` 가 쓰는 find 는 자리를 옮기지 않는다", () => {
    const l = new JumpList()
    const cm = fakeCm()
    l.add(cm, p(1), p(10))
    expect(l.find(-1)?.line).toBe(1)
    expect(l.find(-1)?.line).toBe(1)
  })
})

describe('링크로 도착한 뒤', () => {
  it('도착 전에 적은 점프로는 뒤로 가지 않는다 — 앱의 뒤로가 먼저', () => {
    const l = new JumpList()
    const cm = fakeCm()
    l.add(cm, p(1), p(10)) // 전에 이 문서에서 뛴 것
    noteLinkArrival('b.md')
    expect(l.walk(-1, linkArrival('b.md'))).toBeNull()
    // 도착한 뒤에 뛴 것은 Vim 이 되짚는다. 떠난 자리가 지금 항목과 같아도 지금 뛴 것으로 친다
    l.add(cm, p(10), p(40))
    expect(lines(l.walk(-1, linkArrival('b.md')), l.walk(-1, linkArrival('b.md')))).toEqual([10, null])
    expect(linkArrival('a.md')).toBe(0)
    expect(linkArrival(undefined)).toBe(0)
  })
})

describe('편집기마다 하나', () => {
  it('다른 편집기의 자리로 가지 않는다', () => {
    const { shared, of } = createJumpLists()
    const a = fakeCm()
    const b = fakeCm()
    shared.add(a, p(1), p(10))
    expect(of(b).walk(-1)).toBeNull()
    expect(shared.find(b, -1)).toBeUndefined()
    expect(of(a).walk(-1)?.line).toBe(1)
  })
})
