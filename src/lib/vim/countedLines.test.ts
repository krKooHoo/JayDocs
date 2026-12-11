import { describe, expect, it } from 'vitest'
import { countedLineMotion } from './countedLines'

class Pos {
  constructor(public line: number, public ch: number) {}
}

/** 패키지의 모션 표 흉내 — 원본의 `this` 와 같은 이름들 */
function setup() {
  const motions: Record<string, (...a: unknown[]) => Pos> = {
    moveByDisplayLines: () => new Pos(0, 0),
    moveByScroll: () => new Pos(0, 0),
    moveToColumn: () => new Pos(0, 0),
    moveToEol: () => new Pos(0, 0),
    moveToStartOfLine: () => new Pos(-99, 0),
  }
  countedLineMotion({ CodeMirror: { Pos }, Vim: { defineMotion: (name: string, fn: (...a: unknown[]) => Pos) => { motions[name] = fn } } } as never)
  return motions
}

/** 20줄 문서. `widget` 은 [첫 줄, 줄 수] — 화면 이동이 통째로 건너뛴다(0줄로 센다) */
function run(from: number, count: number, forward: boolean, widget: [number, number] | null = null, extra: Record<string, unknown> = {}) {
  const motions = setup()
  const hidden = (l: number) => !!widget && l >= widget[0] && l < widget[0] + widget[1]
  const cm = {
    firstLine: () => 0,
    lastLine: () => 19,
    getLine: () => '  글',
    charCoords: () => ({ left: 0 }),
    findPosV: (start: Pos, amount: number) => {
      let l = start.line
      for (let n = Math.abs(amount); n > 0; n--) {
        let next = l + Math.sign(amount)
        while (hidden(next)) next += Math.sign(amount)
        if (next < 0 || next > 19) break
        l = next
      }
      return new Pos(l, 0)
    },
  }
  const vim = { lastMotion: null, lastHPos: 0, lastHSPos: 0 }
  return motions.moveByLines.call(motions, cm, new Pos(from, 0), { repeat: count, forward, ...extra }, vim) as Pos
}

describe('횟수를 준 j · k 는 문서 줄을 센다 (DESIGN §69)', () => {
  it('위젯이 없으면 원본과 같다', () => {
    expect(run(2, 5, true).line).toBe(7)
    expect(run(10, 4, false).line).toBe(6)
  })

  it('횟수 없는 j · k 는 위젯을 건너뛴다 (§62 V9)', () => {
    expect(run(3, 1, true, [4, 6]).line).toBe(10)
    expect(run(10, 1, false, [4, 6]).line).toBe(3)
  })

  it('횟수를 주면 위젯을 건너도 커서 줄 ± 횟수 — 상대 번호와 같다', () => {
    expect(run(2, 3, true, [4, 6]).line).toBe(5) // 위젯 안 — 하이브리드가 원문을 보인다
    expect(run(2, 12, true, [4, 6]).line).toBe(14)
    expect(run(12, 10, false, [4, 6]).line).toBe(2)
  })

  it('문서 끝 · 처음에서는 원본처럼', () => {
    expect(run(19, 5, true)).toEqual(new Pos(23, Infinity)) // 편집기가 마지막 줄 끝으로 자른다
    expect(run(0, 3, false).line).toBe(-99) // 줄 처음으로 (moveToStartOfLine)
  })

  it('+ · - 는 첫 글자로 (toFirstChar)', () => {
    expect(run(2, 3, true, null, { toFirstChar: true })).toEqual(new Pos(5, 2))
  })
})
