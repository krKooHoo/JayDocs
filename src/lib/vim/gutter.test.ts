import { beforeEach, describe, expect, it } from 'vitest'
import { defineLineNumberOptions, marksBetween, readMarks, widestMarks } from './gutter'
import { _resetLineNumbersForTest, lineNumbersMode } from '../lineNumbers'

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

/** Vim 의 북마크 흉내 — 줄은 0 부터, 지워진 자리는 null */
const at = (line: number | null) => ({ find: () => (line === null ? null : { line, ch: 0 }) })

describe('마크 읽기 (DESIGN §69)', () => {
  it('a–z · A–Z 만, 지워진 자리는 빼고, 줄 · 글자 순서로', () => {
    const marks = { b: at(4), a: at(4), Z: at(0), '<': at(0), '>': at(9), "'": at(1), '.': at(1), c: at(null), d: undefined }
    expect(readMarks(marks)).toEqual([{ name: 'Z', line: 1 }, { name: 'a', line: 5 }, { name: 'b', line: 5 }])
    expect(readMarks(undefined)).toEqual([])
  })

  it('한 블록이 차지하는 줄의 마크를 모은다 — 위젯 · 접힌 절', () => {
    const marks = readMarks({ c: at(6), a: at(4), b: at(4), z: at(20) })
    expect(marksBetween(marks, 5, 5)).toBe('ab')
    expect(marksBetween(marks, 5, 9)).toBe('abc')
    expect(marksBetween(marks, 1, 4)).toBe('')
  })

  it('칸 폭은 한 줄에 가장 많은 마크 수, 없어도 한 글자', () => {
    expect(widestMarks([])).toBe('m')
    expect(widestMarks(readMarks({ a: at(1) }))).toBe('m')
    expect(widestMarks(readMarks({ a: at(1), b: at(1), c: at(3) }))).toBe('mm')
  })
})

describe(':set nu · rnu 옵션', () => {
  type Callback = (value: boolean | undefined) => unknown
  const options: Record<string, { type: string; aliases: string[]; callback: Callback }> = {}
  defineLineNumberOptions({
    Vim: { defineOption: (name: string, _def: unknown, type: string, aliases: string[], callback: Callback) => { options[name] = { type, aliases, callback } } },
  } as never)

  it('number(nu) · relativenumber(rnu) 를 boolean 으로 등록한다', () => {
    expect(Object.keys(options)).toEqual(['number', 'relativenumber'])
    expect(options.number.aliases).toEqual(['nu'])
    expect(options.relativenumber.aliases).toEqual(['rnu'])
    expect(options.number.type).toBe('boolean')
  })

  it('set 은 앱 설정을 바꾸고, 값이 없으면 지금 값을 읽는다', () => {
    const nu = options.number.callback
    const rnu = options.relativenumber.callback
    expect(nu(undefined)).toBe(false)
    rnu(true) // :set rnu
    expect(lineNumbersMode()).toBe('rel')
    expect(nu(undefined)).toBe(true)
    rnu(false) // :set nornu
    expect(lineNumbersMode()).toBe('abs')
    nu(false) // :set nonu
    expect(lineNumbersMode()).toBe('off')
    nu(true)
    expect(mem.get('jaydocs.lineNumbers')).toBe('abs')
  })
})
