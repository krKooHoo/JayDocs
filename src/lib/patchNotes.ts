import { APP_VERSION } from './pwa'

/**
 * 앱 안의 패치 노트 (DESIGN §67) — `PATCHNOTES.md` 를 그대로 번들에 넣어(`?raw`, 열 때만 받는 청크) 창으로 보인다.
 *
 * - 업데이트가 적용된 뒤 처음 뜰 때(마지막으로 본 버전 ≠ 지금 버전) 알림 하나로 알리고, 그 버전을 기억한다(`jaydocs.seenVersion`).
 *   처음 설치(본 버전 없음)는 알리지 않고 기억만 한다.
 * - 노트는 `## 날짜` 절로 나뉜다. 맨 위 절이 지금 빌드 날짜로 시작하면 "이번 버전", 아니면(노트 없이 올린 배포) 그 날짜를 그대로 쓴다 — 지어 넣지 않는다.
 * - 노트 안의 저장소 상대 링크(`DESIGN.md` · `docs/guide/…`)는 사용자의 문서 폴더에 없는 파일이라 GitHub 주소로 바꿔 새 탭에 연다.
 */

export const SEEN_KEY = 'jaydocs.seenVersion'
export const REPO_URL = 'https://github.com/krKooHoo/JayDocs'

export interface NoteSection {
  /** `## ` 뒤 제목 — 빌드 날짜(`2026-11-24`, 같은 날 둘째는 `2026-11-24-2`) */
  title: string
  /** 그 절의 본문 (앞뒤 빈 줄 뗀 것) */
  body: string
}

/** `## ` 제목으로 절을 나눈다. 첫 `## ` 앞의 머리말은 뺀다 */
export function splitNotes(md: string): NoteSection[] {
  const text = md.replace(/\r\n/g, '\n')
  const out: NoteSection[] = []
  const re = /^## (.+)$/gm
  let m: RegExpExecArray | null
  let last: { title: string; start: number } | null = null
  const push = (end: number) => { if (last) out.push({ title: last.title.trim(), body: text.slice(last.start, end).trim() }) }
  while ((m = re.exec(text))) {
    push(m.index)
    last = { title: m[1], start: m.index + m[0].length }
  }
  push(text.length)
  return out
}

/** 화면 버전(`2026-12-10 · abc1234`)의 날짜. 로컬 빌드는 null */
export function buildDate(version: string): string | null {
  return /^\d{4}-\d{2}-\d{2}/.exec(version)?.[0] ?? null
}

/** 맨 위 절과, 그것이 지금 빌드의 것인지(제목이 빌드 날짜로 시작) */
export function currentSection(sections: readonly NoteSection[], version: string): { section: NoteSection; matches: boolean } | null {
  const s = sections[0]
  if (!s) return null
  const d = buildDate(version)
  return { section: s, matches: d !== null && s.title.startsWith(d) }
}

/** 절 하나를 다시 마크다운으로 */
export function sectionMarkdown(s: NoteSection): string {
  return `## ${s.title}\n\n${s.body}\n`
}

/** 저장소 상대 링크 → GitHub 주소. `http(s):` · `#` · `mailto:` 같은 것은 그대로 */
export function linkNotesToGitHub(md: string, repo = REPO_URL): string {
  return md.replace(/\]\(([^)\s]+)\)/g, (whole, href: string) => {
    if (/^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith('#') || href.startsWith('/')) return whole
    return `](${repo}/blob/main/${href})`
  })
}

/** 새 버전 알림을 띄울까 — 본 버전이 있고(처음 설치가 아니고) 지금과 다를 때 */
export function shouldAnnounce(current: string, seen: string | null): boolean {
  return seen !== null && seen !== current
}

function readSeen(): string | null {
  try { return localStorage.getItem(SEEN_KEY) } catch { return null }
}

export function markSeen(version: string) {
  try { localStorage.setItem(SEEN_KEY, version) } catch { /* 저장 못 하면 다음에 또 알린다 */ }
}

let announced = false
/**
 * 앱이 뜰 때 한 번 — 알릴 버전(지금 버전)을 돌려주고 그 버전을 기억한다. 처음 설치 · 같은 버전 · 이미 알렸으면 null.
 * 알림은 10초 뒤 사라지지만 노트 창은 팔레트 · 시작 화면에서 언제든 연다
 */
export function announceVersion(current = APP_VERSION): string | null {
  if (announced) return null
  announced = true
  const seen = readSeen()
  markSeen(current)
  return shouldAnnounce(current, seen) ? current : null
}

/** 노트 글 — 따로 청크. 실패하면(오프라인 첫 실행) 거부 */
export async function loadNotes(): Promise<string> {
  return (await import('../../PATCHNOTES.md?raw')).default
}

/** 테스트용 */
export function _resetPatchNotesForTest() {
  announced = false
}
