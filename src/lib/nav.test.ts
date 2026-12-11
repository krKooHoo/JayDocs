import { describe, expect, it } from 'vitest'
import { onLineRequest, requestLine } from './nav'

/** 줄 요청 (DESIGN §47 · §72 · §74) — 받을 편집기가 없으면 남겨 두고, 켜지는 편집기가 받는다 */

describe('줄 요청', () => {
  it('내 것이 아니라며 넘긴 편집기 뒤에 켜지는 그 탭의 편집기가 받는다 — 오른쪽 창에 연 링크', () => {
    const path = 'nav-test/a.md'
    const got: string[] = []
    const editor = (tab: string) => onLineRequest(path, (t) => (t.tab && t.tab !== tab ? false : void got.push(tab)))
    // 같은 문서가 왼쪽 뒤쪽 탭(T1)에 이미 떠 있다
    const un1 = editor('T1')
    requestLine(path, { line: 1, anchor: 'x', tab: 'T2' })
    expect(got).toEqual([])
    // 오른쪽에 새로 연 탭(T2)이 켜지며 받는다
    const un2 = editor('T2')
    expect(got).toEqual(['T2'])
    // 받은 요청은 지운다 — 다음에 켜지는 편집기가 또 받지 않는다
    const un3 = editor('T3')
    expect(got).toEqual(['T2'])
    un1(); un2(); un3()
  })

  it('조건이 없으면 떠 있는 편집기가 바로 받는다', () => {
    const path = 'nav-test/b.md'
    const got: number[] = []
    const un = onLineRequest(path, (t) => { got.push(t.line) })
    requestLine(path, { line: 7 })
    expect(got).toEqual([7])
    un()
  })
})
