import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { _resetPatchNotesForTest, announceVersion, buildDate, currentSection, linkNotesToGitHub, loadNotes, sectionMarkdown, shouldAnnounce, splitNotes } from './patchNotes'

const MD = [
  '# 패치 노트',
  '',
  '머리말이에요.',
  '',
  '---',
  '',
  '## 2026-12-10',
  '',
  '**버전 1.1.0** — 기준 커밋 `bec6709`.',
  '',
  '### 새로 생긴 것',
  '- Vim 모드',
  '',
  '## 2026-11-27',
  '',
  '**버전 1.0.0**',
  '',
  '## 2026-11-24-2',
  '같은 날 둘째',
].join('\r\n')

describe('splitNotes — `## 날짜` 절', () => {
  it('머리말은 빼고, 절마다 제목 · 본문. CRLF 도 된다', () => {
    const s = splitNotes(MD)
    expect(s.map((x) => x.title)).toEqual(['2026-12-10', '2026-11-27', '2026-11-24-2'])
    expect(s[0].body).toBe('**버전 1.1.0** — 기준 커밋 `bec6709`.\n\n### 새로 생긴 것\n- Vim 모드')
    expect(s[2].body).toBe('같은 날 둘째')
    expect(sectionMarkdown(s[1])).toBe('## 2026-11-27\n\n**버전 1.0.0**\n')
  })
  it('절이 없으면 빈 목록', () => {
    expect(splitNotes('# 제목\n\n글')).toEqual([])
    expect(currentSection([], '2026-12-10 · abc1234')).toBeNull()
  })
})

describe('이번 버전 절', () => {
  it('맨 위 절 제목이 빌드 날짜로 시작하면 이번 버전 — 같은 날 둘째(-2)도', () => {
    const s = splitNotes(MD)
    expect(currentSection(s, '2026-12-10 · abc1234')).toEqual({ section: s[0], matches: true })
    expect(currentSection([s[2]], '2026-11-24 · abc1234')?.matches).toBe(true)
  })
  it('노트 없이 올린 배포 · 로컬 빌드는 맨 위 절을 그대로 — 이번 버전은 아니라고 표시', () => {
    const s = splitNotes(MD)
    expect(currentSection(s, '2026-12-11 · abc1234')).toEqual({ section: s[0], matches: false })
    expect(currentSection(s, '로컬 빌드')?.matches).toBe(false)
    expect(buildDate('로컬 빌드')).toBeNull()
    expect(buildDate('2026-12-10 · abc1234')).toBe('2026-12-10')
  })
})

describe('링크', () => {
  it('저장소 상대 링크는 GitHub 로, http · # 는 그대로', () => {
    const md = '[설계](DESIGN.md) · [안내](docs/guide/markdown.md#코드-블록) · [커밋](https://github.com/krKooHoo/JayDocs/commits/main) · [위](#새로-생긴-것)'
    expect(linkNotesToGitHub(md)).toBe(
      '[설계](https://github.com/krKooHoo/JayDocs/blob/main/DESIGN.md) · [안내](https://github.com/krKooHoo/JayDocs/blob/main/docs/guide/markdown.md#코드-블록) · [커밋](https://github.com/krKooHoo/JayDocs/commits/main) · [위](#새로-생긴-것)',
    )
  })
})

describe('새 버전 알림', () => {
  const store = new Map<string, string>()
  beforeEach(() => {
    store.clear()
    _resetPatchNotesForTest()
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v) } })
  })
  afterEach(() => vi.unstubAllGlobals())

  it('shouldAnnounce — 본 버전이 있고 다를 때만', () => {
    expect(shouldAnnounce('B', null)).toBe(false)
    expect(shouldAnnounce('B', 'B')).toBe(false)
    expect(shouldAnnounce('B', 'A')).toBe(true)
  })
  it('처음 설치는 기억만, 다음 버전에서 한 번 알리고 기억, 같은 세션에서 다시 묻지 않는다', () => {
    expect(announceVersion('A')).toBeNull()
    expect(store.get('jaydocs.seenVersion')).toBe('A')
    _resetPatchNotesForTest()
    expect(announceVersion('A')).toBeNull() // 같은 버전
    _resetPatchNotesForTest()
    expect(announceVersion('B')).toBe('B')
    expect(store.get('jaydocs.seenVersion')).toBe('B')
    expect(announceVersion('C')).toBeNull() // 이 모듈이 이미 알렸다
  })
})

describe('loadNotes', () => {
  it('PATCHNOTES.md 를 그대로 — 절이 하나 이상, 첫 절은 날짜 제목', async () => {
    const md = await loadNotes()
    expect(md.startsWith('# 패치 노트')).toBe(true)
    const s = splitNotes(md)
    expect(s.length).toBeGreaterThan(0)
    expect(s[0].title).toMatch(/^\d{4}-\d{2}-\d{2}(-\d+)?$/)
  })
})
