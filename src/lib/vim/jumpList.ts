/**
 * Vim 점프 목록 (DESIGN §72) — **편집기마다 하나**. 패키지의 목록은 앱 전체에 하나라, 다른 문서에서 뛴 자리로 이 문서의
 * 커서가 옮겨 갔다. 문서 안의 점프는 Vim 의 것이고, 문서를 넘는 것은 앱의 뒤로 · 앞으로(§50)다 — 목록에서 더 갈 곳이
 * 없으면 `walk` 가 null 을 돌려주고 `links.ts` 가 앱으로 넘긴다.
 *
 * 패키지를 import 하지 않는다 (타입도) — 순수한 목록이라 테스트할 수 있고, 링크를 따라가는 쪽이 도착을 적을 수 있다.
 */
export interface Pos { line: number; ch: number }
/** 패키지의 북마크 — 글이 바뀌면 따라 옮기고, 지워지면 find 가 null */
export interface Mark { find(): Pos | null | undefined; clear(): void }
export interface JumpCm { setBookmark(pos: Pos): Mark }

const MAX = 100
/** 점프를 적은 순서 · 링크로 도착한 순서를 한 줄에 놓는다 */
let seq = 0
const arrivals = new Map<string, number>()

/** 링크를 따라 그 문서로 갔다 — 그보다 전에 적은 점프로는 `Ctrl+O` 가 가지 않는다 (앱의 뒤로가 먼저다) */
export function noteLinkArrival(path: string) {
  arrivals.set(path, ++seq)
}

export function linkArrival(path: string | undefined): number {
  return (path && arrivals.get(path)) || 0
}

const samePos = (a: Pos | null | undefined, b: Pos) => !!a && a.line === b.line && a.ch === b.ch

export class JumpList {
  private items: { mark: Mark; seq: number }[] = []
  private at = -1

  /** `gg` · `G` · `/` · `'a` … — 떠난 자리와 간 자리. 앞으로 갈 것은 버린다 */
  add(cm: JumpCm, from: Pos, to: Pos) {
    const now = ++seq
    for (const e of this.items.splice(this.at + 1)) e.mark.clear()
    const cur = this.items[this.at]
    // 떠난 자리가 지금 항목과 같으면 또 적지 않고, 지금 뛴 것으로 친다
    if (cur && samePos(cur.mark.find(), from)) cur.seq = now
    else this.items.push({ mark: cm.setBookmark(from), seq: now })
    this.items.push({ mark: cm.setBookmark(to), seq: now })
    while (this.items.length > MAX) this.items.shift()!.mark.clear()
    this.at = this.items.length - 1
  }

  /** offset 만큼 간 항목 (지워진 자리는 건너뛰고, since 보다 전에 적은 쪽으로는 뒤로 가지 않는다). 못 움직이면 지금 항목 */
  private target(offset: number, since: number): number {
    const dir = Math.sign(offset)
    let i = this.at
    let left = Math.abs(offset)
    for (let j = i + dir; left > 0 && j >= 0 && j < this.items.length; j += dir) {
      if (dir < 0 && this.items[j].seq < since) break
      if (!this.items[j].mark.find()) continue
      i = j
      left--
    }
    return i
  }

  /** `Ctrl+O`(−) · `Ctrl+I`(+). 갈 곳이 없으면(목록의 처음 · 끝) null */
  walk(offset: number, since = 0): Pos | null {
    const i = this.target(offset, since)
    if (i === this.at) return null
    this.at = i
    return this.items[i].mark.find() ?? null
  }

  /** 자리를 옮기지 않고 본다 — 패키지가 `''` · ``` `` ``` 마크에 쓴다 */
  find(offset: number): Pos | undefined {
    return this.items[this.target(offset, 0)]?.mark.find() ?? undefined
  }

  current(): Mark | undefined {
    return this.items[this.at]?.mark
  }
}

/** 편집기(패키지의 cm)마다 목록. `shared` 는 패키지의 전역 `jumpList` 자리에 넣는다 (같은 모양) */
export function createJumpLists() {
  const lists = new WeakMap<object, JumpList>()
  const of = (cm: object): JumpList => {
    let l = lists.get(cm)
    if (!l) lists.set(cm, (l = new JumpList()))
    return l
  }
  const shared = {
    cachedCursor: undefined as Pos | undefined,
    add: (cm: JumpCm, from: Pos, to: Pos) => of(cm).add(cm, from, to),
    find: (cm: JumpCm, offset: number) => of(cm).find(offset),
    move: (cm: JumpCm, offset: number) => { of(cm).walk(offset); return of(cm).current() },
  }
  return { of, shared }
}
