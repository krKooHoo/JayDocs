import { describe, expect, it } from 'vitest'
import { EditorState } from '@codemirror/state'
import { baseExtensions } from '../cm'
import { classifyBareUrl, classifyLink, findHeading, headingSlugs, linkAt, linkAttrs, linkFromElement, slugifyHeading, type LinkTarget } from './links'

/** 링크 따라가기 (DESIGN §72) */

describe('링크 종류', () => {
  const at = '10-World/Tile/Tile.md'

  it('문서 · 문서의 제목', () => {
    expect(classifyLink('Water.md', at)).toEqual({ kind: 'doc', path: '10-World/Tile/Water.md' })
    expect(classifyLink('../개요.md', at)).toEqual({ kind: 'doc', path: '10-World/개요.md' })
    expect(classifyLink('/README.md', at)).toEqual({ kind: 'doc', path: 'README.md' })
    expect(classifyLink('<my file.md>', at)).toEqual({ kind: 'doc', path: '10-World/Tile/my file.md' })
    expect(classifyLink('Water.md#%EC%84%A4%EC%B9%98', at)).toEqual({ kind: 'doc', path: '10-World/Tile/Water.md', anchor: '설치' })
    expect(classifyLink('Water.md#', at)).toEqual({ kind: 'doc', path: '10-World/Tile/Water.md' })
    expect(classifyLink('표.tsv', at)).toEqual({ kind: 'doc', path: '10-World/Tile/표.tsv' })
  })

  it('같은 문서의 #제목 — 제 파일 이름을 적은 것도', () => {
    expect(classifyLink('#설치-방법', at)).toEqual({ kind: 'anchor', path: at, anchor: '설치-방법' })
    expect(classifyLink('Tile.md#a', at)).toEqual({ kind: 'anchor', path: at, anchor: 'a' })
    expect(classifyLink('#', at)).toBeNull()
  })

  it('웹 주소는 http(s) 만, 그 밖의 바깥 것 · 문서가 아닌 파일은 아니다', () => {
    expect(classifyLink('https://example.com/a#b', at)).toEqual({ kind: 'web', url: 'https://example.com/a#b' })
    expect(classifyLink('HTTP://example.com', at)).toEqual({ kind: 'web', url: 'HTTP://example.com' })
    for (const href of ['mailto:a@b.com', '//example.com', 'javascript:alert(1)', 'C:\\a.md', 'a.png', 'a.exe', '']) expect(classifyLink(href, at)).toBeNull()
  })

  it('글 속의 맨 주소 · www', () => {
    expect(classifyBareUrl('https://a.com')).toEqual({ kind: 'web', url: 'https://a.com' })
    expect(classifyBareUrl('www.a.com')).toEqual({ kind: 'web', url: 'http://www.a.com' })
    expect(classifyBareUrl('a@b.com')).toBeNull()
  })

  it('가져온 폴더(@별칭) 문서의 상대 링크는 그 폴더 안', () => {
    const m = '@수업/03주차/과제.md'
    expect(classifyLink('참고.md', m)).toEqual({ kind: 'doc', path: '@수업/03주차/참고.md' })
    expect(classifyLink('./sub/a.md#제목', m)).toEqual({ kind: 'doc', path: '@수업/03주차/sub/a.md', anchor: '제목' })
    expect(classifyLink('../01주차/a.md', m)).toEqual({ kind: 'doc', path: '@수업/01주차/a.md' })
    expect(classifyLink('/a.md', m)).toEqual({ kind: 'doc', path: '@수업/a.md' })
    expect(classifyLink('../../../a.md', m)).toEqual({ kind: 'doc', path: '@수업/a.md' }) // 그 폴더 밖으로는 못 나간다
  })

  it('<a> 에 실었다가 되읽는다', () => {
    const el = (attrs: Record<string, string>) => ({
      closest: () => ({ getAttribute: (k: string) => attrs[k] ?? null, hasAttribute: (k: string) => k in attrs }),
    }) as unknown as Element
    const all: LinkTarget[] = [
      { kind: 'doc', path: 'a.md' },
      { kind: 'doc', path: 'a.md', anchor: '제목' },
      { kind: 'anchor', path: 'a.md', anchor: '제목' },
      { kind: 'web', url: 'https://a.com' },
    ]
    for (const link of all) expect(linkFromElement(el(linkAttrs(link)))).toEqual(link)
  })
})

describe('편집기 커서의 링크', () => {
  const doc = [
    '[a](x.md#t) <https://a.com> https://b.com [![i](a.png)](y.md) `[no](z.md)`',
    '| [칸](t.md) |',
    '|---|',
  ].join('\n')
  const at = (needle: string, off = 1) => {
    const state = EditorState.create({ doc, selection: { anchor: doc.indexOf(needle) + off }, extensions: baseExtensions('d/a.md', { save: () => {} }) })
    return linkAt(state, 'd/a.md')
  }

  it('[글](주소) — 글 · 주소 어디서든', () => {
    expect(at('[a]')).toEqual({ kind: 'doc', path: 'd/x.md', anchor: 't' })
    expect(at('x.md')).toEqual({ kind: 'doc', path: 'd/x.md', anchor: 't' })
  })

  it('<주소> · 맨 주소', () => {
    expect(at('https://a.com', 3)).toEqual({ kind: 'web', url: 'https://a.com' })
    expect(at('https://b.com', 3)).toEqual({ kind: 'web', url: 'https://b.com' })
  })

  it('그림 링크는 바깥 링크로, 코드 속은 아니다, 표 칸은 된다', () => {
    expect(at('a.png')).toEqual({ kind: 'doc', path: 'd/y.md' })
    expect(at('[no]', 2)).toBeNull()
    expect(at('칸')).toEqual({ kind: 'doc', path: 'd/t.md' })
  })
})

describe('제목 앵커 (GitHub 식)', () => {
  it('소문자, 공백은 -, 글자 · 숫자 · _ · - 만, 한글 그대로', () => {
    expect(slugifyHeading('Hello, World!')).toBe('hello-world')
    expect(slugifyHeading('설치 방법')).toBe('설치-방법')
    expect(slugifyHeading('1. 개요 & 목표')).toBe('1-개요--목표')
    expect(slugifyHeading('snake_case · API-2 (v1.0)')).toBe('snake_case--api-2-v10')
    expect(slugifyHeading('🚀 시작')).toBe('-시작')
  })

  it('같은 제목은 -1 · -2, 이미 있는 이름과도 겹치지 않게', () => {
    expect(headingSlugs(['A', 'A', 'A-1', 'A'])).toEqual(['a', 'a-1', 'a-1-1', 'a-2'])
  })

  it('찾기 — 앵커 그대로, 대문자, 제목 글을 그대로 적은 것', () => {
    const t = ['Install Guide', '설치', '설치']
    expect(findHeading(t, 'install-guide')).toBe(0)
    expect(findHeading(t, 'Install-Guide')).toBe(0)
    expect(findHeading(t, 'Install Guide')).toBe(0)
    expect(findHeading(t, '설치-1')).toBe(2)
    expect(findHeading(t, '없는-제목')).toBe(-1)
  })
})
