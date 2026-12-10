import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { EditorState } from '@codemirror/state'
import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { ensureSyntaxTree } from '@codemirror/language'
import { setBackend } from '../backend'
import { FakeDir, FakeFile, asDir } from '../fsa/fake'
import { FsaBackend } from '../fsa/fsaBackend'
import type { Workspace } from '../fsa/workspace'
import { dismissAllNotices, noticeList } from '../notices'
import { RENAME_MAX, addRename, docMoved, findMissingImage, imageAtCursor, imageLinksOf, importOldImage, moveDocAssets, noteRename, previousPaths, previousPathsOf, relUnderDoc, type RenameLog } from './docAssets'

describe('relUnderDoc — 문서 폴더 아래를 가리키는 상대 경로만', () => {
  it.each([
    ['assets/a.png', 'assets/a.png'],
    ['./assets/a.png', 'assets/a.png'],
    ['<assets/내 문서.png>', 'assets/내 문서.png'],
    ['assets/%ED%95%9C.png', 'assets/한.png'],
    ['assets/x/../a.png', 'assets/a.png'],
    ['a.png#frag', 'a.png'],
  ])('%s → %s', (href, rel) => expect(relUnderDoc(href)).toBe(rel))
  it.each(['../a.png', 'assets/../../a.png', '/assets/a.png', 'https://x.org/a.png', '//cdn/a.png', 'data:image/png;base64,AA', 'C:/a.png', ''])('%s → null', (href) => {
    expect(relUnderDoc(href)).toBeNull()
  })
})

describe('imageLinksOf', () => {
  const text = [
    '# 제목',
    '![화면](assets/a.png "설명") 그리고 ![](./assets/b.png)',
    '![](assets/a.png)', // 같은 그림은 한 번
    '![](../공용/c.png) ![](/assets/d.png) ![](https://x.org/e.png)',
    '<img src="assets/f.png">',
    '[링크](assets/g.png)',
    '```',
    '![](assets/in-code.png)',
    '```',
    '![](<assets/내 그림.png>)',
  ].join('\n')
  it('상대 경로 그림만 — 절대 · http · 위 폴더 · <img> · 그림 아닌 링크 · 코드 블록은 뺀다', () => {
    expect(imageLinksOf(text, '설계/개요.md')).toEqual([
      { href: 'assets/a.png', rel: 'assets/a.png', path: '설계/assets/a.png' },
      { href: './assets/b.png', rel: 'assets/b.png', path: '설계/assets/b.png' },
      { href: '<assets/내 그림.png>', rel: 'assets/내 그림.png', path: '설계/assets/내 그림.png' },
    ])
  })
  it('가져온 폴더의 문서는 @별칭 경로', () => {
    expect(imageLinksOf('![](assets/a.png)', '@참고/a.md')[0].path).toBe('@참고/assets/a.png')
  })
  it('편집기 커서 줄의 그림 — 커서가 든 것, 없으면 첫 것', () => {
    const doc = '가\n![](assets/a.png) ![](assets/b.png)\n나'
    const at = (pos: number) => {
      const s = EditorState.create({ doc, selection: { anchor: pos }, extensions: markdown({ base: markdownLanguage }) })
      ensureSyntaxTree(s, s.doc.length, 5000)
      return imageAtCursor(s, 'd/x.md')?.path ?? null
    }
    expect(at(0)).toBeNull()
    expect(at(2)).toBe('d/assets/a.png')
    expect(at(doc.indexOf('b.png'))).toBe('d/assets/b.png')
  })
})

describe('이름 바꾸기 기록', () => {
  it('예전 경로를 최근 것부터, 여러 번 옮긴 것을 거슬러', () => {
    let log: RenameLog = []
    log = addRename(log, 'a.md', 'x/a.md')
    log = addRename(log, 'other.md', 'o.md')
    log = addRename(log, 'x/a.md', 'y/b.md')
    expect(previousPaths(log, 'y/b.md')).toEqual(['x/a.md', 'a.md'])
    expect(previousPaths(log, 'Y/B.md')).toEqual(['x/a.md', 'a.md'])
    expect(previousPaths(log, 'a.md')).toEqual([])
  })
  it('되돌아온 이름은 한 번만', () => {
    const log: RenameLog = [['a.md', 'b.md'], ['b.md', 'a.md'], ['a.md', 'c.md']]
    expect(previousPaths(log, 'c.md')).toEqual(['a.md', 'b.md'])
  })
  it(`${RENAME_MAX}개까지 — 오래된 것부터 버린다`, () => {
    let log: RenameLog = []
    for (let i = 0; i < RENAME_MAX + 5; i++) log = addRename(log, `${i}.md`, `${i + 1}.md`)
    expect(log).toHaveLength(RENAME_MAX)
    expect(log[0]).toEqual(['5.md', '6.md'])
  })
})

// ---------------------------------------------------------------- 가짜 FSA 로

const store = new Map<string, string>()
beforeEach(() => {
  store.clear()
  vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v) }, removeItem: (k: string) => { store.delete(k) } })
  dismissAllNotices()
})
afterEach(() => { vi.unstubAllGlobals(); FakeFile.moveBlocked = false })

function setup() {
  const root = new FakeDir('Docs')
  const ws: Workspace = { id: 'w1', primary: asDir(root), mounts: [], recent: [] }
  setBackend(new FsaBackend(ws, { save: vi.fn(async () => {}), Observer: null }))
  return { root, ws }
}

const MD = '# 개요\n![](assets/a.png)\n![](./assets/sub/b.png)\n![](../c.png)\n![](assets/없음.png)\n'

describe('moveDocAssets — 문서를 옮긴 뒤 그림을 같은 상대 위치로', () => {
  it('복사하고 원본을 지운다. 문서 바이트는 그대로, 위 폴더 · 없는 그림은 건너뛴다', async () => {
    const { root } = setup()
    root.put('new/개요.md', MD) // 이름 바꾸기는 이미 끝났다
    root.put('old/assets/a.png', new Uint8Array([1, 2, 3]))
    root.put('old/assets/sub/b.png', new Uint8Array([4]))
    root.put('c.png', new Uint8Array([5]))
    const r = await moveDocAssets('old/개요.md', 'new/개요.md')
    expect(r).toEqual({ moved: ['assets/a.png', 'assets/sub/b.png'], copied: [], kept: [], failed: [] })
    expect([...(root.at('new/assets/a.png') as FakeFile).bytes]).toEqual([1, 2, 3])
    expect([...(root.at('new/assets/sub/b.png') as FakeFile).bytes]).toEqual([4])
    expect(root.at('old/assets/a.png')).toBeUndefined()
    expect(root.at('old/assets/sub/b.png')).toBeUndefined()
    expect(root.at('c.png')).toBeDefined()
    expect(root.text('new/개요.md')).toBe(MD)
    // 비게 된 assets/ 는 지운다 (트리에 빈 폴더가 남지 않게). 문서 폴더는 그대로
    expect(root.at('old/assets')).toBeUndefined()
    expect(root.at('old')).toBeDefined()
  })
  it('옮긴 뒤에도 다른 파일이 남은 폴더는 두고, 그 파일도 그대로', async () => {
    const { root } = setup()
    root.put('new/개요.md', MD)
    root.put('old/assets/a.png', new Uint8Array([1]))
    root.put('old/assets/남의그림.png', new Uint8Array([2]))
    await moveDocAssets('old/개요.md', 'new/개요.md')
    expect((root.at('old/assets') as FakeDir).names()).toEqual(['남의그림.png'])
  })
  it('같은 폴더 안에서 이름만 바뀌면 아무것도 하지 않는다', async () => {
    const { root } = setup()
    root.put('d/새이름.md', MD)
    root.put('d/assets/a.png', new Uint8Array([1]))
    expect(await moveDocAssets('d/개요.md', 'd/새이름.md')).toEqual({ moved: [], copied: [], kept: [], failed: [] })
    expect(root.at('d/assets/a.png')).toBeDefined()
  })
  it('새 자리에 같은 이름이 있으면 그 그림은 두고 알린다 (덮어쓰지 않는다)', async () => {
    const { root } = setup()
    root.put('new/개요.md', MD)
    root.put('old/assets/a.png', new Uint8Array([1]))
    root.put('new/assets/a.png', new Uint8Array([9]))
    const r = await moveDocAssets('old/개요.md', 'new/개요.md')
    expect(r.kept).toEqual(['assets/a.png'])
    expect([...(root.at('new/assets/a.png') as FakeFile).bytes]).toEqual([9])
    expect(root.at('old/assets/a.png')).toBeDefined()
  })
  it('같은 폴더의 다른 문서도 쓰는 그림은 복사만 — 원본은 두고 알린다 (코드 리뷰 2026-12-10)', async () => {
    const { root } = setup()
    root.put('new/개요.md', MD)
    root.put('old/다른.md', '![](assets/a.png) ![](./assets/다른것.png)')
    root.put('old/assets/a.png', new Uint8Array([1]))
    root.put('old/assets/sub/b.png', new Uint8Array([4]))
    await docMoved('old/개요.md', 'new/개요.md')
    expect([...(root.at('new/assets/a.png') as FakeFile).bytes]).toEqual([1])
    expect(root.at('old/assets/a.png')).toBeDefined() // 다른.md 가 쓴다
    expect([...(root.at('new/assets/sub/b.png') as FakeFile).bytes]).toEqual([4])
    expect(root.at('old/assets/sub/b.png')).toBeUndefined()
    expect(root.at('old/assets')).toBeDefined() // a.png 가 남아 지우지 않는다
    const texts = noticeList().map((n) => n.text)
    expect(texts).toContain('그림 1개를 함께 옮김')
    expect(texts).toContain('같은 폴더의 다른 문서도 쓰는 그림 1개는 복사만 했습니다 — 원본은 그대로')
  })
  it('마크다운이 아니면 보지 않는다', async () => {
    const { root } = setup()
    root.put('new/a.txt', '![](assets/a.png)')
    root.put('old/assets/a.png', new Uint8Array([1]))
    expect((await moveDocAssets('old/a.txt', 'new/a.txt')).moved).toEqual([])
  })
  it('docMoved — 기록하고 옮기고 "그림 N개를 함께 옮김"', async () => {
    const { root } = setup()
    root.put('new/개요.md', MD)
    root.put('old/assets/a.png', new Uint8Array([1]))
    await docMoved('old/개요.md', 'new/개요.md')
    expect(noticeList().map((n) => n.text)).toContain('그림 1개를 함께 옮김')
    expect(await previousPathsOf('new/개요.md')).toEqual(['old/개요.md'])
    expect(JSON.parse(store.get('jaydocs.renames:w1')!)).toEqual([['old/개요.md', 'new/개요.md']])
  })
})

describe('예전 경로에서 가져오기', () => {
  it('① 이 문서의 예전 경로에서 같은 상대 링크', async () => {
    const { root } = setup()
    root.put('b/개요.md', '![](assets/a.png)')
    root.put('a/assets/a.png', new Uint8Array([7]))
    root.put('z/assets/a.png', new Uint8Array([8]))
    await noteRename('a/개요.md', 'b/개요.md')
    expect(await findMissingImage('b/개요.md', 'assets/a.png')).toEqual({ paths: ['a/assets/a.png'], mine: true })
    await importOldImage('b/개요.md', 'assets/a.png')
    expect([...(root.at('b/assets/a.png') as FakeFile).bytes]).toEqual([7])
    expect(root.at('a/assets/a.png')).toBeUndefined()
    expect(noticeList().at(-1)?.text).toBe('가져옴: a/assets/a.png → b/assets/a.png')
  })
  it('② 없으면 연 폴더 전체(가져온 폴더 포함)의 assets/ 에서 같은 이름 — assets 가 아닌 폴더는 빼고', async () => {
    const { root, ws } = setup()
    root.put('b/개요.md', '![](assets/a.png)')
    root.put('그림/a.png', new Uint8Array([1]))
    const m = new FakeDir('참고')
    m.put('x/assets/A.png', new Uint8Array([2]))
    ws.mounts.push({ alias: '참고', handle: asDir(m), readOnly: false })
    expect(await findMissingImage('b/개요.md', 'assets/a.png')).toEqual({ paths: ['@참고/x/assets/A.png'], mine: false })
    await importOldImage('b/개요.md', 'assets/a.png')
    expect([...(root.at('b/assets/a.png') as FakeFile).bytes]).toEqual([2])
    // ② 는 다른 문서의 그림일 수 있다 — 복사만, 원본은 둔다 (코드 리뷰 2026-12-10)
    expect(m.at('x/assets/A.png')).toBeDefined()
    expect(noticeList().at(-1)?.text).toBe('가져옴(복사): @참고/x/assets/A.png → b/assets/a.png — 다른 문서의 그림일 수 있어 원본은 두었습니다')
  })
  it('읽기 전용으로 가져온 곳에서 (① 내 그림을) 가져오면 복사만 하고 알린다', async () => {
    const { root, ws } = setup()
    root.put('b/개요.md', '![](assets/a.png)')
    const m = new FakeDir('참고')
    m.put('assets/a.png', new Uint8Array([2]))
    ws.mounts.push({ alias: '참고', handle: asDir(m), readOnly: true })
    await noteRename('@참고/개요.md', 'b/개요.md')
    await importOldImage('b/개요.md', 'assets/a.png')
    expect(root.at('b/assets/a.png')).toBeDefined()
    expect(m.at('assets/a.png')).toBeDefined()
    expect(noticeList().at(-1)?.text).toContain('원본은 지우지 못했습니다')
  })
  it('그림이 있거나 후보가 없으면 알리기만', async () => {
    const { root } = setup()
    root.put('b/개요.md', '')
    root.put('b/assets/a.png', new Uint8Array([1]))
    await importOldImage('b/개요.md', 'assets/a.png')
    expect(noticeList().at(-1)?.text).toBe('그림이 이미 있습니다: b/assets/a.png')
    await importOldImage('b/개요.md', 'assets/없음.png')
    expect(noticeList().at(-1)?.text).toContain('찾지 못했습니다')
  })
})
