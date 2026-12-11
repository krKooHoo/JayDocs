import { beforeEach, describe, expect, it } from 'vitest'
import { EditorState } from '@codemirror/state'
import {
  _resetLineNumbersForTest, applyVimNumberOption, cursorLineOf, cycleLineNumbers, lineNumbersCommandLabel, lineNumbersComp, lineNumbersExtension,
  lineNumbersMode, nextLineNumbersMode, onLineNumbers, relativeDistance, setLineNumbersMode, vimNumberOption,
} from './lineNumbers'
import { baseExtensions } from './cm'

/** vitest 의 node 환경에는 localStorage 가 없다 — 이 파일에서만 흉내 */
const mem = new Map<string, string>()
;(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => { mem.set(k, String(v)) },
  removeItem: (k: string) => { mem.delete(k) },
}

beforeEach(() => {
  mem.clear()
  _resetLineNumbersForTest()
})

describe('줄 번호 설정 (DESIGN §69)', () => {
  it('기본은 끔, 저장된 값을 읽는다. 모르는 값은 끔', () => {
    expect(lineNumbersMode()).toBe('off')
    for (const [stored, want] of [['abs', 'abs'], ['rel', 'rel'], ['1', 'off'], ['', 'off']] as const) {
      mem.set('jaydocs.lineNumbers', stored)
      _resetLineNumbersForTest()
      expect(lineNumbersMode()).toBe(want)
    }
  })

  it('끔 → 번호 → 번호+거리 → 끔을 돌고, 저장하고, 구독자에게 알린다', () => {
    let calls = 0
    const un = onLineNumbers(() => { calls++ })
    expect([cycleLineNumbers(), cycleLineNumbers(), cycleLineNumbers()]).toEqual(['abs', 'rel', 'off'])
    expect(mem.get('jaydocs.lineNumbers')).toBe('off')
    expect(calls).toBe(3)
    setLineNumbersMode('off') // 같은 값은 알리지 않는다
    expect(calls).toBe(3)
    un()
    setLineNumbersMode('rel')
    expect(calls).toBe(3)
    expect(mem.get('jaydocs.lineNumbers')).toBe('rel')
  })

  it('팔레트 명령 이름은 다음 상태를 보인다', () => {
    expect(lineNumbersCommandLabel('off')).toBe('줄 번호 보이기 바꾸기 → 번호')
    expect(lineNumbersCommandLabel('abs')).toBe('줄 번호 보이기 바꾸기 → 번호 + 커서와의 거리')
    expect(lineNumbersCommandLabel('rel')).toBe('줄 번호 보이기 바꾸기 → 끄기')
    expect(nextLineNumbersMode('rel')).toBe('off')
  })

  it('거리는 커서 줄이 0, 위아래 같다', () => {
    expect([18, 19, 20, 21].map((n) => relativeDistance(n, 19))).toEqual([1, 0, 1, 2])
    const st = EditorState.create({ doc: 'a\nb\nc', selection: { anchor: 4 } })
    expect(cursorLineOf(st)).toBe(3)
  })

  it('Vim 의 :set nu · nonu · rnu · nornu 를 세 상태로 옮긴다', () => {
    const modes = ['off', 'abs', 'rel'] as const
    expect(modes.map((m) => applyVimNumberOption(m, 'number', true))).toEqual(['abs', 'abs', 'rel']) // :set nu
    expect(modes.map((m) => applyVimNumberOption(m, 'number', false))).toEqual(['off', 'off', 'off']) // :set nonu
    expect(modes.map((m) => applyVimNumberOption(m, 'relativenumber', true))).toEqual(['rel', 'rel', 'rel']) // :set rnu
    expect(modes.map((m) => applyVimNumberOption(m, 'relativenumber', false))).toEqual(['off', 'abs', 'abs']) // :set nornu
    expect(modes.map((m) => vimNumberOption(m, 'number'))).toEqual([false, true, true])
    expect(modes.map((m) => vimNumberOption(m, 'relativenumber'))).toEqual([false, false, true])
  })
})

describe('편집기 확장', () => {
  it('끄면 아무것도 없고, 켜면 baseExtensions 의 칸에 들어간다', () => {
    expect(lineNumbersExtension('off')).toEqual([])
    const off = EditorState.create({ doc: 'a', extensions: baseExtensions('a.md') })
    expect(lineNumbersComp.get(off)).toEqual([])
    setLineNumbersMode('rel')
    for (const path of ['a.md', 'a.txt', 'a.json']) {
      const st = EditorState.create({ doc: '{}', extensions: baseExtensions(path) })
      expect(lineNumbersComp.get(st)).not.toEqual([])
    }
  })
})
