import { beforeEach, describe, expect, it, vi } from 'vitest'
import { EditorState, type TransactionSpec } from '@codemirror/state'
import type { EditorView } from '@codemirror/view'
import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { ensureSyntaxTree } from '@codemirror/language'
import { setBackend } from '../backend'
import { FakeDir, asDir, asFile } from '../fsa/fake'
import { FsaBackend } from '../fsa/fsaBackend'
import type { Workspace } from '../fsa/workspace'
import { dismissAllNotices, noticeList } from '../notices'
import { clipboardImages, docStem, freeImageName, imageFileName, imageMarkdown, imageUrlOf, saveImages, timeStamp, urlStaysRaw } from './pasteImage'

describe('이름 규칙', () => {
  it('yyyyMMdd-HHmmss (이 컴퓨터 시각)', () => {
    expect(timeStamp(new Date(2026, 11, 10, 9, 5, 7))).toBe('20261210-090507')
  })
  it('문서 이름 — 확장자를 떼고, 폴더 · 가져온 폴더는 뺀다', () => {
    expect(docStem('개요.md')).toBe('개요')
    expect(docStem('@참고/설계/내 문서.v2.md')).toBe('내 문서.v2')
  })
  it('같은 이름이면 -2, -3', async () => {
    expect(imageFileName('개요', '20261210-090507', 'png')).toBe('개요-20261210-090507.png')
    expect(imageFileName('개요', '20261210-090507', 'png', 2)).toBe('개요-20261210-090507-2.png')
    const taken = new Set(['개요-1-1.png', '개요-1-1-2.png'])
    expect(await freeImageName('개요', '1-1', 'png', (n) => taken.has(n))).toBe('개요-1-1-3.png')
    expect(await freeImageName('개요', '1-1', 'jpg', (n) => taken.has(n))).toBe('개요-1-1.jpg')
  })
  it('빈칸 · 괄호가 있는 경로는 <…> 로 감싼다', () => {
    expect(imageMarkdown('assets/a.png')).toBe('![](assets/a.png)')
    expect(imageMarkdown('assets/내 문서-1.png')).toBe('![](<assets/내 문서-1.png>)')
    expect(imageMarkdown('assets/a(1).png')).toBe('![](<assets/a(1).png>)')
  })
})

describe('그림 URL 판정 (I5)', () => {
  it.each([
    ['https://example.com/a.png', 'https://example.com/a.png'],
    ['  http://x.org/p/b.JPEG\n', 'http://x.org/p/b.JPEG'],
    ['https://x.org/c.webp', 'https://x.org/c.webp'],
    ['https://x.org/d.svg', 'https://x.org/d.svg'],
    ['https://x.org/e.gif', 'https://x.org/e.gif'],
  ])('%s → 그림', (text, url) => {
    expect(imageUrlOf(text)).toBe(url)
  })
  it.each([
    'https://www.youtube.com/watch?v=abc',
    'https://x.org/a.png?raw=1',
    'https://x.org/page.html',
    'ftp://x.org/a.png',
    'assets/a.png',
    '그림 https://x.org/a.png',
    'https://x.org/a.png\nhttps://x.org/b.png',
  ])('%s → 그대로', (text) => {
    expect(imageUrlOf(text)).toBeNull()
  })
})

describe('그림 URL 을 그대로 둘 자리 (코드 리뷰 2026-12-10)', () => {
  const at = (text: string) => {
    const pos = text.indexOf('|')
    const doc = text.slice(0, pos) + text.slice(pos + 1)
    const st = EditorState.create({ doc, selection: { anchor: pos }, extensions: [markdown({ base: markdownLanguage })] })
    ensureSyntaxTree(st, doc.length, 1000)
    return st
  }
  it.each([
    '[로고](|',
    '[로고](<|',
    '[로고](|)',
    '![](|)',
    '[로고](https://x.org|)',
    '`코드 |`',
    '```\n|\n```',
    '<div>|</div>',
  ])('%s → 그대로', (t) => expect(urlStaysRaw(at(t))).toBe(true))
  it.each(['본문 |', '|', '# 제목\n\n|\n', '- 항목 |', '[로고](a) |'])('%s → 바꾼다', (t) => expect(urlStaysRaw(at(t))).toBe(false))
})

/** DataTransfer 대신 — 쓰는 부분만 */
function clip(o: { text?: string; files?: File[]; items?: { kind: string; type: string; file: File | null }[] }) {
  return {
    getData: (t: string) => (t === 'text/plain' ? o.text ?? '' : ''),
    files: o.files ?? [],
    items: (o.items ?? []).map((it) => ({ kind: it.kind, type: it.type, getAsFile: () => it.file })),
  } as unknown as DataTransfer
}
const png = (name = 'a.png') => new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], name, { type: 'image/png' })

describe('클립보드의 그림', () => {
  it('그림 파일만 있으면 그것', () => {
    expect(clipboardImages(clip({ files: [png(), new File(['x'], 'a.txt', { type: 'text/plain' })] }))).toHaveLength(1)
  })
  it('files 가 비면 items 에서', () => {
    expect(clipboardImages(clip({ items: [{ kind: 'file', type: 'image/png', file: png() }, { kind: 'string', type: 'text/html', file: null }] }))).toHaveLength(1)
  })
  it('글이 함께 있으면(Excel · Word) 그림으로 보지 않는다', () => {
    expect(clipboardImages(clip({ text: 'A\tB', files: [png()] }))).toEqual([])
  })
})

// ---------------------------------------------------------------- 저장 + 링크

function setup() {
  const root = new FakeDir('Docs')
  const ws: Workspace = { id: 'w1', primary: asDir(root), mounts: [], recent: [] }
  const b = new FsaBackend(ws, { save: vi.fn(async () => {}), Observer: null })
  setBackend(b)
  return { root, ws, b }
}

/** EditorView 대신 — 상태 · dispatch 만 (시험 환경에 DOM 이 없다) */
function fakeView(doc: string, cursor: number, readOnly = false) {
  const v = {
    state: EditorState.create({ doc, selection: { anchor: cursor }, extensions: readOnly ? EditorState.readOnly.of(true) : [] }),
    dom: { isConnected: true },
    dispatch(...specs: TransactionSpec[]) { v.state = v.state.update(...specs).state },
  }
  return v as typeof v & EditorView
}

beforeEach(() => { dismissAllNotices(); vi.useRealTimers() })

describe('붙여넣기 → assets/ 에 저장하고 상대 경로 링크', () => {
  it('문서와 같은 폴더의 assets/ 에, 커서에 링크 — 여러 장이면 줄마다, 같은 이름은 -2', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 10, 14, 3, 9))
    const { root } = setup()
    root.put('설계/개요.md', '가\n')
    const view = fakeView('가\n', 1)
    await saveImages(view, '설계/개요.md', [png(), new File([new Uint8Array([1, 2])], 'b.jpg', { type: 'image/jpeg' }), png()])
    expect(view.state.doc.toString()).toBe('가![](assets/개요-20261210-140309.png)\n![](assets/개요-20261210-140309.jpg)\n![](assets/개요-20261210-140309-2.png)\n')
    expect((root.at('설계/assets') as FakeDir).names()).toEqual(['개요-20261210-140309-2.png', '개요-20261210-140309.jpg', '개요-20261210-140309.png'])
    expect([...(root.at('설계/assets/개요-20261210-140309.png') as { bytes: Uint8Array }).bytes]).toEqual([0x89, 0x50, 0x4e, 0x47])
  })
  it('문서 파일은 건드리지 않는다 — 편집기에 한 줄이 들어갈 뿐 (저장은 사용자가)', async () => {
    const { root } = setup()
    root.put('a.md', 'x')
    await saveImages(fakeView('x', 1), 'a.md', [png()])
    expect(root.text('a.md')).toBe('x')
  })
  it('지원하지 않는 형식은 저장하지 않고 알린다', async () => {
    const { root } = setup()
    root.put('a.md', '')
    const view = fakeView('', 0)
    await saveImages(view, 'a.md', [new Blob([new Uint8Array([1])], { type: 'image/bmp' })])
    expect(view.state.doc.toString()).toBe('')
    expect(root.at('assets')).toBeUndefined()
    expect(noticeList().at(-1)?.text).toContain('붙일 수 없는 그림 형식')
  })
  it('읽기 전용 편집기 · 파일 하나만 가져온 곳은 저장하지 않고 알린다', async () => {
    const { root, ws } = setup()
    root.put('a.md', '')
    await saveImages(fakeView('', 0, true), 'a.md', [png()])
    expect(root.at('assets')).toBeUndefined()
    expect(noticeList().at(-1)?.text).toContain('읽기 전용이라 그림을 저장할 수 없습니다')

    const other = new FakeDir('밖')
    const f = other.put('제출.md', '')
    ws.mounts.push({ alias: '제출', handle: asFile(f), readOnly: false })
    dismissAllNotices()
    const view = fakeView('', 0)
    await saveImages(view, '@제출/제출.md', [png()])
    expect(view.state.doc.toString()).toBe('')
    expect(other.names()).toEqual(['제출.md'])
    expect(noticeList().at(-1)?.text).toContain('읽기 전용이라 그림을 저장할 수 없습니다')
  })
  it('가져온 폴더(쓰기 가능)는 그 폴더 안에 저장한다', async () => {
    const { ws } = setup()
    const m = new FakeDir('참고')
    m.put('노트/a.md', '')
    ws.mounts.push({ alias: '참고', handle: asDir(m), readOnly: false })
    const view = fakeView('', 0)
    await saveImages(view, '@참고/노트/a.md', [png()])
    expect(view.state.doc.toString()).toMatch(/^!\[\]\(assets\/a-\d{8}-\d{6}\.png\)$/)
    expect((m.at('노트/assets') as FakeDir).children).toHaveLength(1)
  })
})
