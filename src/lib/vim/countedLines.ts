/**
 * `5j` 가 상대 줄 번호와 같은 줄에 닿게 (DESIGN §69).
 *
 * 패키지(`@replit/codemirror-vim-core` 0.1.0)의 `moveByLines` 는 화면으로 `repeat` 줄 내려간 곳이 문서의 `repeat` 줄보다 멀면
 * 화면 쪽을 택한다. 화면 이동은 블록 위젯(표 · Mermaid · tsv-view)과 접힌 절을 0줄로 세어, 위젯을 건너는 `3j` 가 8줄을 갔다
 * (하이브리드에서 실측). 횟수를 줬을 때(2 이상)는 문서 줄만 센다 — 닿은 줄이 위젯 안이면 하이브리드가 원문을 보인다.
 * 횟수 없는 `j` · `k` 는 그대로다 (위젯 · 접힌 절을 건너뛴다, §62 V9).
 *
 * 아래 모션은 원본 그대로이고 바꾼 것은 `hasMarkedText` 의 조건 하나. 패키지를 올리면 원본과 견줘 본다.
 */
type VimModule = typeof import('@replit/codemirror-vim')

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any

export function countedLineMotion(m: VimModule) {
  const Pos = (m.CodeMirror as Loose).Pos
  // `this` 는 Vim 의 모션 표 — 원본처럼 옆 모션과 견준다
  m.Vim.defineMotion('moveByLines', function (this: Loose, cm: Loose, head: Loose, motionArgs: Loose, vim: Loose) {
    let endCh = head.ch
    switch (vim.lastMotion) {
      case this.moveByLines:
      case this.moveByDisplayLines:
      case this.moveByScroll:
      case this.moveToColumn:
      case this.moveToEol:
        endCh = vim.lastHPos
        break
      default:
        vim.lastHPos = endCh
    }
    const repeat = motionArgs.repeat + (motionArgs.repeatOffset || 0)
    let line = motionArgs.forward ? head.line + repeat : head.line - repeat
    const first = cm.firstLine()
    const last = cm.lastLine()
    const posV = cm.findPosV(head, motionArgs.forward ? repeat : -repeat, 'line', vim.lastHSPos)
    // 원본과 다른 곳 — 횟수를 줬으면 화면 이동이 더 멀어도 문서 줄을 따른다
    const hasMarkedText = motionArgs.repeat <= 1 && (motionArgs.forward ? posV.line > line : posV.line < line)
    if (hasMarkedText) {
      line = posV.line
      endCh = posV.ch
    }
    if (line < first && head.line === first) return this.moveToStartOfLine(cm, head, motionArgs, vim)
    // 원본의 moveToEol(…, keepHPos) — 마지막 줄에서 더 내려가면 줄 끝, 기억한 칸은 그대로
    if (line > last && head.line === last) return new Pos(head.line + motionArgs.repeat - 1, Infinity)
    if (motionArgs.toFirstChar) {
      const text: string = cm.getLine(line) ?? ''
      const nonBlank = text.search(/\S/)
      endCh = nonBlank === -1 ? text.length : nonBlank
      vim.lastHPos = endCh
    }
    vim.lastHSPos = cm.charCoords(new Pos(line, endCh), 'div').left
    return new Pos(line, endCh)
  } as Loose)
}
