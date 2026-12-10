import { describe, expect, it } from 'vitest'
import { pasteBlock } from './edits'
import { parseTable, serializeTable } from './table'
import { editInView, emptyView, makeRowView, viewOrder, withSort } from './view'

// 평문 TSV 붙여넣기(Sheets · Excel 에서 복사한 것) — 표보다 넓으면 끝에 열을 늘린다 (DESIGN §64)
describe('pasteBlock: 열 늘리기', () => {
  const TYPED = '#string\tint\r\nKey\tN\r\nA\t1\r\nB\t2\r\n'

  it('넓은 블록 → 끝에 열 추가, 타입 행의 새 칸은 string, 행도 같이 늘린다', () => {
    const t = parseTable(TYPED, 'Item.tsv')
    const p = pasteBlock(t, 3, 0, [['B2', '20', 'x', 'y'], ['C', '30', 'z', 'w']], { typeRow: 0 })
    expect(p.addedCols).toBe(2)
    expect(p.addedRows).toBe(1)
    expect(p.table.width).toBe(4)
    // EOL(CRLF) · 끝 개행은 그대로
    expect(serializeTable(p.table)).toBe('#string\tint\tstring\tstring\r\nKey\tN\t\t\r\nA\t1\t\t\r\nB2\t20\tx\ty\r\nC\t30\tz\tw\r\n')
  })

  it('타입 행이 없는 표(CSV)는 새 열을 비워 둔다', () => {
    const t = parseTable('이름,점수\n홍길동,90\n', '목록.csv')
    const p = pasteBlock(t, 1, 1, [['85', '1반', '메모']])
    expect(p.addedCols).toBe(2)
    expect(p.addedRows).toBe(0)
    expect(serializeTable(p.table)).toBe('이름,점수,,\n홍길동,85,1반,메모\n')
  })

  it('머리글 행에 붙이면 값만 놓는다 (머리글 추정 없음)', () => {
    const t = parseTable(TYPED, 'Item.tsv')
    const p = pasteBlock(t, 1, 1, [['Count', 'Name', 'Desc']], { typeRow: 0 })
    expect(p.addedCols).toBe(2)
    expect(p.addedRows).toBe(0)
    expect(serializeTable(p.table)).toBe('#string\tint\tstring\tstring\r\nKey\tCount\tName\tDesc\r\nA\t1\t\t\r\nB\t2\t\t\r\n')
  })

  it('타입 행에 붙이면 붙인 값이 새 칸의 string 을 덮는다', () => {
    const t = parseTable(TYPED, 'Item.tsv')
    const p = pasteBlock(t, 0, 1, [['byte', 'float']], { typeRow: 0 })
    expect(p.addedCols).toBe(1)
    expect(p.table.rows[0].cells).toEqual(['#string', 'byte', 'float'])
  })

  it('폭이 딱 맞으면 열을 늘리지 않고 바꾼 칸의 행만 다시 쓴다', () => {
    const t = parseTable(TYPED, 'Item.tsv')
    const p = pasteBlock(t, 2, 0, [['A2', '9']], { typeRow: 0 })
    expect(p.addedCols).toBe(0)
    expect(p.addedRows).toBe(0)
    expect(p.table.width).toBe(2)
    expect(p.table.rows[0]).toBe(t.rows[0])
    expect(p.table.rows[3]).toBe(t.rows[3])
    expect(serializeTable(p.table)).toBe('#string\tint\r\nKey\tN\r\nA2\t9\r\nB\t2\r\n')
  })

  it('들쭉날쭉한 블록은 가장 긴 줄만큼 늘린다', () => {
    const t = parseTable('a\tb\n1\t2\n', 'x.tsv')
    const p = pasteBlock(t, 1, 1, [['p'], ['q', 'r', 's']])
    expect(p.addedCols).toBe(2)
    expect(p.addedRows).toBe(1)
    expect(serializeTable(p.table)).toBe('a\tb\t\t\n1\tp\t\t\n\tq\tr\ts\n')
  })

  it('정렬 보기에서 열이 늘어나는 붙여넣기는 표를 바꾸지 않는다 (Grid 는 그 전에 막는다)', () => {
    const t = parseTable(TYPED, 'Item.tsv')
    const rv = makeRowView(t, 2, viewOrder(t, 2, withSort(emptyView(2), 1, -1)))
    expect(editInView(t, rv, (vt) => pasteBlock(vt, 2, 1, [['5', 'x']], { typeRow: 0 }).table)).toBe(t)
  })
})
