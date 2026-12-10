/**
 * 파일 복제의 이름 규칙 (DESIGN §63 D1, 순수 함수). Finder 의 "복사본" 과 같다:
 * `개요.md` → `개요 복사본.md` → 있으면 `개요 복사본 2.md` · `3` …
 * 복사본을 다시 복제하면 꼬리를 떼고 같은 줄에서 다음 번호 — `개요 복사본.md` → `개요 복사본 2.md` (`복사본 복사본` 이 되지 않는다).
 */

const COPY = '복사본'
/** 이름 끝의 ` 복사본` · ` 복사본 N` */
const TAIL = new RegExp(` ${COPY}(?: (\\d+))?$`)

/** 이름 → [확장자 앞, 확장자]. 맨 앞 점(`.env`)은 확장자가 아니다 */
function splitExt(name: string): [string, string] {
  const dot = name.lastIndexOf('.')
  return dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, '']
}

/** n 번째 복사본의 이름 (1 은 번호 없이) */
function nth(stem: string, ext: string, n: number) {
  return `${stem} ${COPY}${n > 1 ? ` ${n}` : ''}${ext}`
}

/**
 * 같은 폴더에서 쓰지 않은 복사본 이름. taken 은 그 폴더에 이미 있는 이름인가 —
 * 소문자로 바꾼 이름을 받는다 (Windows 는 대소문자를 가리지 않는다)
 */
export function copyName(name: string, taken: (lowerName: string) => boolean): string {
  const [full, ext] = splitExt(name)
  const m = TAIL.exec(full)
  const stem = m ? full.slice(0, m.index) : full
  // 복사본을 복제하면 그 번호 다음부터 (없는 번호를 앞에서 메우지 않는다 — Finder 와 같다)
  let n = m ? (m[1] ? Number(m[1]) : 1) + 1 : 1
  while (taken(nth(stem, ext, n).toLowerCase())) n++
  return nth(stem, ext, n)
}
