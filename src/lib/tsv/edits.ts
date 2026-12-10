import { cellAt, emptyRow, type TsvRow, type TsvTable } from './model'

/**
 * 표 편집 연산. 전부 순수 함수 — 바뀐 게 없으면 같은 객체를 돌려준다 (되돌리기 스택이 이것으로 중복을 거른다).
 * 바뀐 행만 `raw: null` 인 새 행이 되고 나머지 행 객체는 그대로 공유한다.
 */

export interface CellEdit {
  r: number
  c: number
  v: string
}

/** 포함 범위 (r1 ≤ r2, c1 ≤ c2) */
export interface CellRange {
  r1: number
  c1: number
  r2: number
  c2: number
}

function withRows(t: TsvTable, rows: readonly TsvRow[], width = t.width): TsvTable {
  return { ...t, rows, width }
}

export function setCell(t: TsvTable, r: number, c: number, v: string): TsvTable {
  return setCells(t, [{ r, c, v }])
}

/** 여러 셀을 한 번에. 표 끝을 넘는 행은 새로 만든다. width 밖의 열은 무시한다 (호출 쪽에서 잘라 알린다) */
export function setCells(t: TsvTable, edits: readonly CellEdit[]): TsvTable {
  if (edits.length === 0) return t
  const touched = new Map<number, { cells: string[]; dirty: boolean }>()
  for (const e of edits) {
    if (e.c < 0 || e.c >= t.width || e.r < 0) continue
    let entry = touched.get(e.r)
    if (!entry) {
      const row = t.rows[e.r]
      const cells = row ? [...row.cells] : []
      while (cells.length < t.width) cells.push('')
      entry = { cells, dirty: !row }
      touched.set(e.r, entry)
    }
    if (entry.cells[e.c] !== e.v) {
      entry.cells[e.c] = e.v
      entry.dirty = true
    }
  }
  const dirtyRows = [...touched].filter(([, e]) => e.dirty)
  if (dirtyRows.length === 0) return t
  const rows = [...t.rows]
  for (const [r, e] of dirtyRows) {
    while (rows.length < r) rows.push(emptyRow(t.width))
    // CSV 의 따옴표 칸 정보(원래 칸 수 포함)는 셀을 고쳐도 남긴다 — 다시 쓸 때 모양을 지키려고
    const quoted = t.rows[r]?.quoted
    rows[r] = quoted ? { raw: null, cells: e.cells, quoted } : { raw: null, cells: e.cells }
  }
  return withRows(t, rows)
}

export function insertRows(t: TsvTable, at: number, count = 1): TsvTable {
  if (count <= 0) return t
  const idx = Math.max(0, Math.min(at, t.rows.length))
  const fresh = Array.from({ length: count }, () => emptyRow(t.width))
  return withRows(t, [...t.rows.slice(0, idx), ...fresh, ...t.rows.slice(idx)])
}

export function deleteRows(t: TsvTable, at: number, count = 1): TsvTable {
  if (count <= 0 || at < 0 || at >= t.rows.length) return t
  return withRows(t, [...t.rows.slice(0, at), ...t.rows.slice(at + count)])
}

/** r 행부터 count 행을 복제해 바로 아래에 넣는다. 복제본은 수정된 행으로 취급한다 (raw 없음) */
export function duplicateRows(t: TsvTable, r: number, count = 1): TsvTable {
  if (r < 0 || r >= t.rows.length || count <= 0) return t
  const src = t.rows.slice(r, r + count)
  const copies: TsvRow[] = src.map((row) => ({ raw: null, cells: [...row.cells] }))
  const end = r + src.length
  return withRows(t, [...t.rows.slice(0, end), ...copies, ...t.rows.slice(end)])
}

export function duplicateRow(t: TsvTable, r: number): TsvTable {
  return duplicateRows(t, r, 1)
}

export function moveRow(t: TsvTable, from: number, to: number): TsvTable {
  if (from === to || from < 0 || from >= t.rows.length || to < 0 || to >= t.rows.length) return t
  const rows = [...t.rows]
  const [row] = rows.splice(from, 1)
  rows.splice(to, 0, row)
  return withRows(t, rows)
}

/**
 * 행 [r1..r2] 를 한 칸 위(-1) · 아래(+1)로 (DESIGN §42 K5). 행 객체를 그대로 옮기므로 원문(raw)이 남는다 —
 * diff 에는 옮긴 행과 자리를 바꾼 이웃 한 행만 나온다. 끝에 닿았으면 같은 표.
 */
export function moveRows(t: TsvTable, r1: number, r2: number, dir: -1 | 1): TsvTable {
  if (r1 < 0 || r2 < r1 || r2 >= t.rows.length) return t
  const other = dir < 0 ? r1 - 1 : r2 + 1
  if (other < 0 || other >= t.rows.length) return t
  const rows = [...t.rows]
  const [row] = rows.splice(other, 1)
  rows.splice(dir < 0 ? r2 : r1, 0, row)
  return withRows(t, rows)
}

function isBlankRow(row: TsvRow | undefined): boolean {
  return !row || row.cells.every((c) => c.trim() === '')
}

/**
 * 행 [r1..r2] 를 dir 로 옮길 수 있나. 되면 null, 아니면 알릴 말 — 빈 문자열이면 조용히 아무것도 하지 않는다(끝에 닿음).
 * - 머리글 · 타입 행(headerRows 위)은 옮기지 않고, 본문 행도 그 위로 올라가지 않는다.
 * - `_Field` 시트(field)는 빈 줄로 나눈 블록의 항목만 그 블록 안에서 옮긴다 — 블록 이름 줄(블록 첫 행) · 빈 줄은 옮기지 않고 넘지도 않는다.
 */
export function canMoveRows(t: TsvTable, r1: number, r2: number, dir: -1 | 1, opts: { headerRows: number; field: boolean }): string | null {
  const n = t.rows.length
  if (r1 < 0 || r2 >= n || r2 < r1) return ''
  if (r1 < opts.headerRows) return '머리글 · 타입 행은 옮기지 않습니다'
  const other = dir < 0 ? r1 - 1 : r2 + 1
  if (other < opts.headerRows || other >= n) return ''
  if (!opts.field) return null
  /** 블록의 항목 줄 — 빈 줄도 아니고 블록 첫 행(위가 빈 줄이거나 파일 첫 줄)도 아니다 */
  const isEntry = (r: number) => !isBlankRow(t.rows[r]) && r > 0 && !isBlankRow(t.rows[r - 1])
  for (let r = r1; r <= r2; r++) {
    if (!isEntry(r)) return '_Field 시트는 블록 안의 항목만 옮깁니다 — 블록 이름 줄 · 빈 줄은 옮기지 않습니다'
  }
  return isEntry(other) ? null : ''
}

/** 열 삽입 — 모든 행이 수정된 행이 된다 (불가피, DESIGN §6.1) */
export function insertColumns(t: TsvTable, at: number, count = 1): TsvTable {
  if (count <= 0) return t
  const idx = Math.max(0, Math.min(at, t.width))
  const width = t.width + count
  const blanks = new Array<string>(count).fill('')
  const rows = t.rows.map((row) => {
    const cells = [...row.cells]
    while (cells.length < t.width) cells.push('')
    cells.splice(idx, 0, ...blanks)
    return { raw: null, cells } as TsvRow
  })
  return withRows(t, rows, width)
}

export function insertColumn(t: TsvTable, at: number): TsvTable {
  return insertColumns(t, at, 1)
}

export function deleteColumns(t: TsvTable, at: number, count = 1): TsvTable {
  if (count <= 0 || at < 0 || at >= t.width) return t
  const n = Math.min(count, t.width - at)
  if (n >= t.width) return t // 열을 전부 지울 수는 없다
  const width = t.width - n
  const rows = t.rows.map((row) => {
    const cells = [...row.cells]
    while (cells.length < t.width) cells.push('')
    cells.splice(at, n)
    return { raw: null, cells } as TsvRow
  })
  return withRows(t, rows, width)
}

export function deleteColumn(t: TsvTable, at: number): TsvTable {
  return deleteColumns(t, at, 1)
}

/** 배열에서 [from, from+count) 를 떼어 옮긴 뒤 첫 원소가 to 에 오게 놓는다. 열 너비 배열에도 같은 걸 쓴다 */
export function moveSpan<T>(arr: readonly T[], from: number, count: number, to: number): T[] {
  const out = [...arr]
  const moved = out.splice(from, count)
  out.splice(to, 0, ...moved)
  return out
}

/**
 * 열 옮기기: from 부터 count 개 열을 떼어, 옮긴 뒤 첫 열이 to 에 오게 놓는다 (0 ≤ to ≤ width - count).
 * to === from 이거나 범위를 벗어나면 그대로. 열 삽입·삭제처럼 모든 행이 수정된 행이 된다 (DESIGN §6.1)
 */
export function moveColumns(t: TsvTable, from: number, count: number, to: number): TsvTable {
  if (count <= 0 || from < 0 || from + count > t.width || to < 0 || to + count > t.width || to === from) return t
  const rows = t.rows.map((row) => {
    const cells = [...row.cells]
    while (cells.length < t.width) cells.push('')
    return { raw: null, cells: moveSpan(cells, from, count, to) } as TsvRow
  })
  return withRows(t, rows)
}

/** 빈 파일에 타입 행 · 헤더 행 · 빈 데이터 행을 만든다 */
export function seedTypedTable(t: TsvTable): TsvTable {
  if (t.rows.length > 0) return t
  const width = Math.max(t.width, 2)
  const typeRow: TsvRow = { raw: null, cells: ['#string', ...new Array<string>(width - 1).fill('string')] }
  const headRow: TsvRow = { raw: null, cells: ['Key', ...new Array<string>(width - 1).fill('')] }
  return withRows(t, [typeRow, headRow, emptyRow(width)], width)
}

/** 빈 CSV 시작: 머리글 행 + 빈 행 하나 (CSV 는 첫 줄이 머리글) */
export function seedHeaderTable(t: TsvTable, width = 3): TsvTable {
  if (t.rows.length > 0) return t
  const w = Math.max(t.width, width)
  return withRows(t, [emptyRow(w), emptyRow(w)], w)
}

/**
 * 붙여넣기(평문 TSV — Sheets · Excel 에서 복사한 것): 블록을 (r, c) 에 놓는다. 되돌리기 한 번에 들어가도록 표 하나로 돌려준다.
 * 열이 모자라면 끝에 늘리고(타입 행이 있으면 새 열 타입은 string — pasteHeadedBlock 과 같은 규칙), 행이 모자라면 아래에 늘린다.
 * 잘라 내지 않는다 (DESIGN §64). 머리글 행 · 타입 행에 붙여도 값만 놓는다
 */
export function pasteBlock(
  t: TsvTable,
  r: number,
  c: number,
  block: readonly (readonly string[])[],
  opts: { typeRow: number } = { typeRow: -1 },
): { table: TsvTable; addedCols: number; addedRows: number } {
  const w = Math.max(0, ...block.map((line) => line.length))
  let table = t
  let addedCols = 0
  if (c + w > t.width) {
    addedCols = c + w - t.width
    table = insertColumns(table, t.width, addedCols)
    if (opts.typeRow >= 0 && opts.typeRow < table.rows.length) {
      table = setCells(table, Array.from({ length: addedCols }, (_, i) => ({ r: opts.typeRow, c: t.width + i, v: 'string' })))
    }
  }
  const edits: CellEdit[] = []
  for (let i = 0; i < block.length; i++) {
    const line = block[i]
    for (let j = 0; j < line.length; j++) edits.push({ r: r + i, c: c + j, v: line[j] })
  }
  const addedRows = Math.max(0, r + block.length - t.rows.length)
  return { table: setCells(table, edits), addedCols, addedRows }
}

export interface HeadedPaste {
  table: TsvTable
  /** 늘린 열 수 (끝에 붙인다) */
  addedCols: number
  addedRows: number
  /** expand=false 라 잘라 낸 열 수 */
  clippedCols: number
  /** 값이 들어간 범위 (붙인 뒤 선택용) */
  range: CellRange
}

/**
 * 머리글이 있는 표(마크다운 표·`<th>` HTML 표)를 (r, c) 에 붙인다. 되돌리기 한 번에 들어가도록 표 하나로 돌려준다.
 * - `headerRow`: 표의 머리글 행 번호 (타입 행 TSV 1, CSV 0). 없으면 -1. `typeRow`: 타입 행 번호 또는 -1
 * - 활성 행이 머리글 행이거나 그 위면 머리글은 머리글 행에, 데이터는 그 아래부터 (표를 통째로 바꿔 넣기).
 *   본문이면 데이터는 r 부터, 머리글은 대상 열의 머리글 칸이 비어 있을 때만 채운다 (있는 열 이름은 지킨다).
 *   머리글 행이 없는 표나 빈 표는 머리글도 한 행으로 r 부터 넣는다.
 * - 열이 모자라면 `expand` 일 때 끝에 열을 늘린다 (타입 행이 있으면 새 열 타입은 string). 아니면 잘라 낸다.
 * - 값은 이미 형식에 맞게 다듬어져 있어야 한다 (sanitizeFor)
 */
export function pasteHeadedBlock(
  t: TsvTable,
  r: number,
  c: number,
  b: { header: readonly string[]; rows: readonly (readonly string[])[] },
  opts: { headerRow: number; typeRow: number; expand: boolean },
): HeadedPaste {
  const w = Math.max(b.header.length, ...b.rows.map((row) => row.length))
  const need = c + w
  let table = t
  let addedCols = 0
  if (need > t.width && opts.expand) {
    addedCols = need - t.width
    table = insertColumns(table, t.width, addedCols)
    const typeRow = opts.typeRow >= 0 ? table.rows[opts.typeRow] : undefined
    if (typeRow) table = setCells(table, Array.from({ length: addedCols }, (_, i) => ({ r: opts.typeRow, c: t.width + i, v: 'string' })))
  }
  const clippedCols = Math.max(0, need - table.width)

  const hasHeader = opts.headerRow >= 0 && t.rows.length > opts.headerRow
  const edits: CellEdit[] = []
  const put = (rr: number, line: readonly string[], onlyEmpty = false) => {
    for (let j = 0; j < line.length; j++) {
      if (onlyEmpty && cellAt(table, rr, c + j) !== '') continue
      edits.push({ r: rr, c: c + j, v: line[j] })
    }
  }
  let top: number
  let bottom: number
  if (hasHeader && r <= opts.headerRow) {
    put(opts.headerRow, b.header)
    b.rows.forEach((line, i) => put(opts.headerRow + 1 + i, line))
    top = opts.headerRow
    bottom = opts.headerRow + b.rows.length
  } else if (hasHeader) {
    put(opts.headerRow, b.header, true)
    b.rows.forEach((line, i) => put(r + i, line))
    top = r
    bottom = r + Math.max(0, b.rows.length - 1)
  } else {
    put(r, b.header)
    b.rows.forEach((line, i) => put(r + 1 + i, line))
    top = r
    bottom = r + b.rows.length
  }
  table = setCells(table, edits)
  return {
    table,
    addedCols,
    addedRows: Math.max(0, table.rows.length - t.rows.length),
    clippedCols,
    range: { r1: top, c1: c, r2: bottom, c2: Math.min(table.width, need) - 1 },
  }
}

/** 범위의 셀 값들 (클립보드 블록용) */
export function rangeBlock(t: TsvTable, g: CellRange): string[][] {
  const out: string[][] = []
  for (let r = g.r1; r <= g.r2; r++) {
    const row: string[] = []
    for (let c = g.c1; c <= g.c2; c++) row.push(t.rows[r]?.cells[c] ?? '')
    out.push(row)
  }
  return out
}

/** 범위를 한 값으로 채운다 (빈 문자열이면 지우기) */
export function fillRange(t: TsvTable, g: CellRange, v: string): TsvTable {
  const edits: CellEdit[] = []
  const rMax = Math.min(g.r2, t.rows.length - 1)
  for (let r = g.r1; r <= rMax; r++) for (let c = g.c1; c <= g.c2; c++) edits.push({ r, c, v })
  return setCells(t, edits)
}

/** Ctrl+D: 범위 첫 행을 아래 행들에 복사. 한 행이면 바로 위 행을 그 행에 복사 (Sheets 와 같다) */
export function fillDown(t: TsvTable, g: CellRange): TsvTable {
  let src = g.r1
  let from = g.r1 + 1
  if (g.r1 === g.r2) {
    if (g.r1 === 0) return t
    src = g.r1 - 1
    from = g.r1
  }
  const edits: CellEdit[] = []
  for (let r = from; r <= g.r2; r++) for (let c = g.c1; c <= g.c2; c++) edits.push({ r, c, v: t.rows[src]?.cells[c] ?? '' })
  return setCells(t, edits)
}

/** Ctrl+R: 범위 첫 열을 오른쪽 열들에 복사. 한 열이면 바로 왼쪽 열을 복사 */
export function fillRight(t: TsvTable, g: CellRange): TsvTable {
  let src = g.c1
  let from = g.c1 + 1
  if (g.c1 === g.c2) {
    if (g.c1 === 0) return t
    src = g.c1 - 1
    from = g.c1
  }
  const edits: CellEdit[] = []
  for (let r = g.r1; r <= g.r2; r++) for (let c = from; c <= g.c2; c++) edits.push({ r, c, v: t.rows[r]?.cells[src] ?? '' })
  return setCells(t, edits)
}

// ---------------------------------------------------------------- 채우기 핸들

/**
 * 채우기 핸들을 (r, c) 까지 끌었을 때 채울 범위 (원본 범위 바깥만). 원본 안이면 null.
 * Sheets 처럼 원본에서 더 멀리 벗어난 축 하나로만 넓힌다 (같으면 세로). 위·왼쪽으로도 끈다.
 */
export function fillTarget(source: CellRange, r: number, c: number): CellRange | null {
  const dr = r > source.r2 ? r - source.r2 : r < source.r1 ? r - source.r1 : 0
  const dc = c > source.c2 ? c - source.c2 : c < source.c1 ? c - source.c1 : 0
  if (dr === 0 && dc === 0) return null
  const { r1, c1, r2, c2 } = source
  if (Math.abs(dr) >= Math.abs(dc)) {
    return dr > 0 ? { r1: r2 + 1, c1, r2: r, c2 } : { r1: Math.max(0, r), c1, r2: r1 - 1, c2 }
  }
  return dc > 0 ? { r1, c1: c2 + 1, r2, c2: c } : { r1, c1: Math.max(0, c), r2, c2: c1 - 1 }
}

const PLAIN_NUMBER = /^[-+]?\d+(\.\d+)?$/

/**
 * 숫자 칸이 2개 이상이고 등차수열이면 k 번째 값(원본 첫 칸이 k = 0)을 만드는 함수, 아니면 null.
 * 소수점 자릿수는 원본에서 가장 긴 쪽을 따르고, 정수로 바꿔 계산해 0.1 + 0.2 같은 오차를 피한다.
 */
function arithmeticSeries(values: readonly string[]): ((k: number) => string) | null {
  if (values.length < 2) return null
  const nums = values.map((v) => v.trim())
  if (!nums.every((v) => PLAIN_NUMBER.test(v))) return null
  const dec = Math.max(...nums.map((v) => { const i = v.indexOf('.'); return i < 0 ? 0 : v.length - i - 1 }))
  if (dec > 12) return null
  const scale = 10 ** dec
  const ints = nums.map((v) => Math.round(Number(v) * scale))
  const step = ints[1] - ints[0]
  for (let i = 2; i < ints.length; i++) if (ints[i] - ints[i - 1] !== step) return null
  return (k) => {
    const s = ((ints[0] + step * k) / scale).toFixed(dec)
    return /^-0(\.0*)?$/.test(s) ? s.slice(1) : s
  }
}

/**
 * 채우기 핸들 (Google Sheets 와 같다). source 의 값을 target 에 무늬로 되풀이한다.
 * 끄는 방향(세로면 열마다, 가로면 행마다)으로 숫자 칸이 2개 이상이고 등차수열이면 수열을 잇는다 (1, 2 → 3, 4 …).
 * 숫자 한 칸은 그냥 복사한다. target 은 source 바로 아래·위(같은 열 범위) 또는 오른쪽·왼쪽(같은 행 범위)에
 * 붙은 범위여야 한다 — 아니면 그대로. 표 끝을 넘는 행은 새로 만든다 (setCells).
 */
export function fillSeries(t: TsvTable, source: CellRange, target: CellRange): TsvTable {
  if (target.r1 > target.r2 || target.c1 > target.c2 || target.r1 < 0 || target.c1 < 0) return t
  const vertical = target.c1 === source.c1 && target.c2 === source.c2 && (target.r1 === source.r2 + 1 || target.r2 === source.r1 - 1)
  const horizontal = target.r1 === source.r1 && target.r2 === source.r2 && (target.c1 === source.c2 + 1 || target.c2 === source.c1 - 1)
  if (!vertical && !horizontal) return t
  const mod = (k: number, n: number) => ((k % n) + n) % n
  const edits: CellEdit[] = []
  if (vertical) {
    const n = source.r2 - source.r1 + 1
    for (let c = target.c1; c <= target.c2; c++) {
      const values = Array.from({ length: n }, (_, i) => cellAt(t, source.r1 + i, c))
      const series = arithmeticSeries(values)
      for (let r = target.r1; r <= target.r2; r++) {
        const k = r - source.r1
        edits.push({ r, c, v: series ? series(k) : values[mod(k, n)] })
      }
    }
  } else {
    const n = source.c2 - source.c1 + 1
    for (let r = target.r1; r <= target.r2; r++) {
      const values = Array.from({ length: n }, (_, i) => cellAt(t, r, source.c1 + i))
      const series = arithmeticSeries(values)
      for (let c = target.c1; c <= target.c2; c++) {
        const k = c - source.c1
        edits.push({ r, c, v: series ? series(k) : values[mod(k, n)] })
      }
    }
  }
  return setCells(t, edits)
}
