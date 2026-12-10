import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ConflictError, CopyTargetExistsError, type ChangeEvent, type TreeEntry } from '../backend'
import { MOUNT_SCAN_LIMIT } from '../roots.mjs'
import { FakeDir, FakeFile, asDir, asFile } from './fake'
import { FsaBackend, decodeText } from './fsaBackend'
import type { Workspace } from './workspace'

function setup(Observer: typeof FileSystemObserver | null = null) {
  const root = new FakeDir('Docs')
  const ws: Workspace = { id: 'w1', primary: asDir(root), mounts: [], recent: [] }
  const save = vi.fn(async () => {})
  return { root, ws, save, b: new FsaBackend(ws, { save, Observer }) }
}

const flat = (es: TreeEntry[], out: string[] = []) => {
  for (const e of es) { out.push(e.path); if (e.children) flat(e.children, out) }
  return out
}

afterEach(() => { FakeFile.moveBlocked = false })

describe('읽기 · 인코딩', () => {
  it('BOM 과 줄바꿈을 그대로 돌려준다', async () => {
    const { root, b } = setup()
    const f = root.put('a.md', new Uint8Array([0xef, 0xbb, 0xbf, 0x61, 0x0d, 0x0a]))
    const r = await b.read('a.md')
    expect(r.text).toBe('﻿a\r\n')
    expect(r.encoding).toBe('utf-8')
    expect(r.mtime).toBe(f.lastModified)
  })
  it('UTF-8 이 아니면 EUC-KR 로 읽고 알린다', () => {
    expect(decodeText(new Uint8Array([0xc7, 0xd1, 0xb1, 0xdb, 0x0a]))).toEqual({ text: '한글\n', encoding: 'euc-kr' })
  })
  it('UTF-16 · 바이너리는 거부한다', () => {
    expect(() => decodeText(new Uint8Array([0xff, 0xfe, 0x41, 0x00]))).toThrow('UTF-16')
    expect(() => decodeText(new Uint8Array([0x41, 0x00, 0x42]))).toThrow('바이너리')
  })
  it('5 MB 를 넘으면 열지 않는다', async () => {
    const { root, b } = setup()
    root.put('big.tsv', new Uint8Array(5 * 1024 * 1024 + 1).fill(0x61))
    await expect(b.read('big.tsv')).rejects.toThrow('너무 큽니다')
  })
  it('없는 파일은 알아들을 수 있는 말로', async () => {
    const { b } = setup()
    await expect(b.read('없음.md')).rejects.toThrow('경로가 없습니다')
  })
  it('stat 은 내용을 읽지 않고 수정 시각만 준다 — 5 MB 를 넘는 파일도, 없는 파일은 거부', async () => {
    const { root, b } = setup()
    const f = root.put('a.md', 'A')
    expect((await b.stat('a.md')).mtime).toBe(f.lastModified)
    const big = root.put('big.tsv', new Uint8Array(5 * 1024 * 1024 + 1).fill(0x61))
    expect((await b.stat('big.tsv')).mtime).toBe(big.lastModified)
    await expect(b.stat('없음.md')).rejects.toThrow()
  })
})

describe('경로 검사', () => {
  it.each(['../x.md', 'a/../x.md', './x.md', 'C:/x.md', '.git/config', 'a/.git/hooks/x', 'a//b.md', ''])('%s 거부', async (p) => {
    const { b } = setup()
    await expect(b.read(p)).rejects.toThrow()
    await expect(b.write(p, 'x', null)).rejects.toThrow()
  })
  it('없는 별칭은 거부, 주 폴더의 진짜 @폴더는 허용', async () => {
    const { root, b } = setup()
    await expect(b.read('@없음/a.md')).rejects.toThrow('가져온 폴더가 없습니다')
    root.put('@진짜/a.md', 'A')
    expect((await b.read('@진짜/a.md')).text).toBe('A')
  })
})

describe('저장', () => {
  it('글자 하나 안 바꾸고 바이트 왕복', async () => {
    const { root, b } = setup()
    const raw = '﻿# 제목\r\n본문\nc\r마지막'
    root.put('a.md', raw)
    const { text, mtime } = await b.read('a.md')
    await b.write('a.md', text, mtime)
    expect(root.text('a.md')).toBe(raw)
  })
  it('새 파일과 없는 폴더를 만든다', async () => {
    const { root, b } = setup()
    const r = await b.write('새/폴더/a.md', 'x', null)
    expect(root.text('새/폴더/a.md')).toBe('x')
    expect(r.mtime).toBe((root.at('새/폴더/a.md') as FakeFile).lastModified)
  })
  it('디스크가 더 새로우면 충돌 — 디스크 내용을 같이 주고 덮어쓰지 않는다', async () => {
    const { root, b } = setup()
    const f = root.put('a.md', '처음')
    const { mtime } = await b.read('a.md')
    f.bytes = new TextEncoder().encode('외부 수정')
    f.lastModified = mtime + 5000
    const err = await b.write('a.md', '내 수정', mtime).catch((e) => e)
    expect(err).toBeInstanceOf(ConflictError)
    expect(err.text).toBe('외부 수정')
    expect(err.mtime).toBe(mtime + 5000)
    expect(root.text('a.md')).toBe('외부 수정')
  })
  it('이미 있는 파일을 baseMtime 없이 쓰면 충돌 (새 파일 이름이 겹칠 때)', async () => {
    const { root, b } = setup()
    root.put('a.md', '있음')
    await expect(b.write('a.md', '', null)).rejects.toBeInstanceOf(ConflictError)
    expect(root.text('a.md')).toBe('있음')
  })
  it('UTF-8 이 아닌 파일은 convert 때만 덮어쓴다', async () => {
    const { root, b } = setup()
    root.put('a.txt', new Uint8Array([0xc7, 0xd1, 0xb1, 0xdb]))
    const { mtime } = await b.read('a.txt')
    await expect(b.write('a.txt', '한글', mtime)).rejects.toThrow('UTF-8 이 아닌')
    await b.write('a.txt', '한글', mtime, { convert: true })
    expect(root.text('a.txt')).toBe('한글')
  })
  it('잠긴 파일: 이해할 수 있는 오류, 원본 유지', async () => {
    const { root, b } = setup()
    const f = root.put('a.tsv', '원본')
    const { mtime } = await b.read('a.tsv')
    f.locked = true
    await expect(b.write('a.tsv', '새 내용', mtime)).rejects.toThrow('다른 프로그램이 파일을 열고')
    expect(root.text('a.tsv')).toBe('원본')
  })
  it('폴더 자리에 쓰지 않는다', async () => {
    const { root, b } = setup()
    root.put('d/x.md', 'x')
    await expect(b.write('d', 'x', null)).rejects.toThrow('파일이 아닙니다')
  })
})

describe('이름 바꾸기', () => {
  it('move 로 바꾸고 다른 폴더로 옮긴다', async () => {
    const { root, b } = setup()
    root.put('a.md', 'A')
    await b.rename('a.md', 'b.md')
    expect(root.names()).toEqual(['b.md'])
    await b.rename('b.md', '새폴더/c.md')
    expect(root.text('새폴더/c.md')).toBe('A')
    expect(root.at('b.md')).toBeUndefined()
  })
  it('있는 파일을 덮어쓰지 않는다 (move 는 덮어쓴다)', async () => {
    const { root, b } = setup()
    root.put('a.md', 'A')
    root.put('b.md', 'B')
    await expect(b.rename('a.md', 'b.md')).rejects.toThrow('대상이 이미 있습니다')
    await expect(b.rename('a.md', 'B.MD')).rejects.toThrow('대상이 이미 있습니다')
    expect(root.text('a.md')).toBe('A')
    expect(root.text('b.md')).toBe('B')
  })
  it('대소문자만 바꿀 수 있다', async () => {
    const { root, b } = setup()
    root.put('a.md', 'A')
    await b.rename('a.md', 'A.md')
    expect(root.names()).toEqual(['A.md'])
  })
  it('move 가 막히면 복사 후 삭제 (Chrome)', async () => {
    FakeFile.moveBlocked = true
    const { root, b } = setup()
    root.put('a.md', '﻿내용\r\n')
    await b.rename('a.md', 'sub/b.md')
    expect(root.text('sub/b.md')).toBe('﻿내용\r\n')
    expect(root.at('a.md')).toBeUndefined()
  })
  it('move 가 막혀도 있는 파일을 덮어쓰지 않는다', async () => {
    FakeFile.moveBlocked = true
    const { root, b } = setup()
    root.put('a.md', 'A')
    root.put('b.md', 'B')
    await expect(b.rename('a.md', 'b.md')).rejects.toThrow('대상이 이미 있습니다')
    expect(root.text('b.md')).toBe('B')
  })
  it('move 가 막혀도 대소문자만 바꿀 때 내용을 잃지 않는다', async () => {
    FakeFile.moveBlocked = true
    const { root, b } = setup()
    root.put('a.md', 'A')
    await b.rename('a.md', 'A.md')
    expect(root.names()).toEqual(['A.md'])
    expect(root.text('A.md')).toBe('A')
  })
  it('복사가 잘못되면 원본을 지우지 않는다', async () => {
    FakeFile.moveBlocked = true
    const { root, b } = setup()
    root.put('a.md', 'A')
    const dst = root.put('sub/x.md', 'x')
    dst.parent.children = []
    const orig = FakeDir.prototype.getFileHandle
    vi.spyOn(FakeDir.prototype, 'getFileHandle').mockImplementation(async function (this: FakeDir, name: string, opts?: { create?: boolean }) {
      if (name === 'b.md') { const f = new FakeFile(name, this); f.locked = true; return f }
      return orig.call(this, name, opts)
    })
    await expect(b.rename('a.md', 'sub/b.md')).rejects.toThrow()
    vi.restoreAllMocks()
    expect(root.text('a.md')).toBe('A')
  })
  it('폴더는 바꾸지 않는다', async () => {
    const { root, b } = setup()
    root.put('d/x.md', 'x')
    await expect(b.rename('d', 'e')).rejects.toThrow('탐색기')
    expect(root.text('d/x.md')).toBe('x')
  })
  it('루트를 넘나들 수 없다', async () => {
    const { root, b, ws } = setup()
    root.put('a.md', 'A')
    ws.mounts.push({ alias: 'm', handle: asDir(new FakeDir('M')), readOnly: false })
    await expect(b.rename('a.md', '@m/a.md')).rejects.toThrow('옮길 수 없습니다')
  })
})

describe('복제 (DESIGN §63)', () => {
  it('바이트 그대로 — BOM · CRLF · EUC-KR 을 바꾸지 않고, 원본은 그대로', async () => {
    const { root, b } = setup()
    const bom = new Uint8Array([0xef, 0xbb, 0xbf, 0x61, 0x0d, 0x0a])
    const euc = new Uint8Array([0xc7, 0xd1, 0xb1, 0xdb, 0x0d, 0x0a])
    root.put('a.md', bom)
    root.put('d/b.tsv', euc)
    await b.copy('a.md', 'a 복사본.md')
    await b.copy('d/b.tsv', 'd/b 복사본.tsv')
    expect((root.at('a 복사본.md') as FakeFile).bytes).toEqual(bom)
    expect((root.at('d/b 복사본.tsv') as FakeFile).bytes).toEqual(euc)
    expect((root.at('a.md') as FakeFile).bytes).toEqual(bom)
  })
  it('트리 변경을 알린다 (rename)', async () => {
    const { root, b } = setup()
    root.put('a.md', 'A')
    const seen: ChangeEvent[] = []
    const off = b.subscribe((e) => seen.push(e))
    await b.copy('a.md', 'a 복사본.md')
    off()
    expect(seen).toContainEqual({ type: 'change', event: 'rename', path: 'a 복사본.md' })
  })
  it('대상이 있으면 거부한다 (대소문자 무시) — 있는 파일은 그대로', async () => {
    const { root, b } = setup()
    root.put('a.md', 'A')
    root.put('A 복사본.md', 'B')
    await expect(b.copy('a.md', 'a 복사본.md')).rejects.toBeInstanceOf(CopyTargetExistsError)
    expect(root.text('A 복사본.md')).toBe('B')
    await expect(b.copy('a.md', 'A.MD')).rejects.toThrow('같은 경로')
  })
  it('폴더 · 없는 파일은 거부한다', async () => {
    const { root, b } = setup()
    root.put('d/x.md', 'x')
    await expect(b.copy('d', 'd 복사본')).rejects.toThrow('폴더는 복제할 수 없습니다')
    await expect(b.copy('없음.md', '없음 복사본.md')).rejects.toThrow('원본이 없습니다')
    expect(root.names()).toEqual(['d'])
  })
  it('쓰다 실패하면 반쯤 만든 파일을 남기지 않는다', async () => {
    const { root, b } = setup()
    root.put('a.md', 'A')
    const orig = FakeDir.prototype.getFileHandle
    vi.spyOn(FakeDir.prototype, 'getFileHandle').mockImplementation(async function (this: FakeDir, name: string, opts?: { create?: boolean }) {
      const h = await orig.call(this, name, opts)
      if (name === 'a 복사본.md') (h as FakeFile).locked = true
      return h
    })
    await expect(b.copy('a.md', 'a 복사본.md')).rejects.toThrow('복제하지 못했습니다')
    vi.restoreAllMocks()
    expect(root.names()).toEqual(['a.md'])
  })
  it('쓰기 가능한 가져온 폴더 안에서 된다', async () => {
    const { b, ws } = setup()
    const m = new FakeDir('M')
    m.put('x.md', 'X')
    ws.mounts.push({ alias: 'm', handle: asDir(m), readOnly: false })
    await b.copy('@m/x.md', '@m/x 복사본.md')
    expect(m.text('x 복사본.md')).toBe('X')
  })
  it('읽기 전용 · 가져온 폴더의 루트 · 파일 하나만 가져온 곳은 거부한다', async () => {
    const { b, ws } = setup()
    const ro = new FakeDir('R')
    ro.put('x.md', 'X')
    ws.mounts.push({ alias: 'r', handle: asDir(ro), readOnly: true })
    await expect(b.copy('@r/x.md', '@r/x 복사본.md')).rejects.toThrow('읽기 전용으로 가져온 폴더')
    expect(ro.names()).toEqual(['x.md'])
    const w = new FakeDir('W')
    ws.mounts.push({ alias: 'w', handle: asDir(w), readOnly: false })
    await expect(b.copy('@w', '@w 복사본')).rejects.toThrow('가져온 폴더 자체')
    const d = new FakeDir('수강생')
    const f = d.put('제출.md', '# 제출\n')
    await b.addRoot(asFile(f))
    await expect(b.copy('@제출/제출.md', '@제출/제출 복사본.md')).rejects.toThrow('파일 하나만 가져온 곳')
    expect(d.names()).toEqual(['제출.md'])
  })
})

describe('지우기 · 폴더', () => {
  it('파일 · 빈 폴더 · 재귀', async () => {
    const { root, b } = setup()
    root.put('a.md', 'A')
    root.put('d/x.md', 'x')
    await b.remove('a.md')
    await expect(b.remove('d')).rejects.toThrow('비어 있지 않은')
    await b.remove('d', true)
    expect(root.names()).toEqual([])
    await expect(b.remove('없음.md')).rejects.toThrow('파일이 없습니다')
  })
  it('mkdir 는 중간 폴더까지', async () => {
    const { root, b } = setup()
    await b.mkdir('a/b/c')
    expect(root.at('a/b/c')?.kind).toBe('directory')
  })
})

describe('트리', () => {
  it('문서만, 숨김·node_modules 제외, 폴더 먼저 가나다순', async () => {
    const { root, b } = setup()
    for (const p of ['나.md', '가.tsv', 'x.png', '.hidden/a.md', 'node_modules/a.md', '폴더/다.csv', '폴더/x.exe', '빈폴더/x.png', 'Library/a.md']) root.put(p, 'x')
    const t = await b.tree()
    expect(flat(t.entries)).toEqual(['빈폴더', '폴더', '폴더/다.csv', 'Library', 'Library/a.md', '가.tsv', '나.md'])
    expect(t.truncated).toBe(false)
    expect(t.root).toBe('Docs')
  })
  it('가져온 폴더는 @별칭 경로, 빈 폴더 접기, Unity 폴더 제외', async () => {
    const { b, ws } = setup()
    const m = new FakeDir('Unity')
    for (const p of ['Library/a.md', 'Temp/a.md', 'Assets/a.md', 'Assets/Art/x.png']) m.put(p, 'x')
    ws.mounts.push({ alias: 'u', handle: asDir(m), readOnly: true })
    const t = await b.tree()
    expect(flat(t.mounts[0].entries)).toEqual(['@u/Assets', '@u/Assets/a.md'])
    expect(t.mounts[0]).toMatchObject({ alias: 'u', folder: 'Unity', readOnly: true, error: null })
  })
  it('항목이 많으면 잘린 것을 알린다', async () => {
    const { root, b } = setup()
    const dir = root
    for (let i = 0; i <= MOUNT_SCAN_LIMIT; i++) dir.children.push(new FakeFile(`f${i}.md`, dir))
    expect((await b.tree()).truncated).toBe(true)
  })
  it('가져온 폴더가 사라져도 나머지는 보인다', async () => {
    const { root, b, ws } = setup()
    root.put('a.md', 'A')
    const m = new FakeDir('M')
    m.entries = async function* () { throw Object.assign(new Error('x'), { name: 'NotFoundError' }) }
    ws.mounts.push({ alias: 'm', handle: asDir(m), readOnly: false })
    const t = await b.tree()
    expect(flat(t.entries)).toEqual(['a.md'])
    expect(t.mounts[0].error).toContain('경로가 없습니다')
  })
  it('안쪽 폴더를 못 읽으면 건너뛴다', async () => {
    const { root, b } = setup()
    root.put('a.md', 'A')
    const d = root.put('d/x.md', 'x').parent
    d.entries = async function* () { throw Object.assign(new Error('x'), { name: 'NotAllowedError' }) }
    expect(flat((await b.tree()).entries)).toEqual(['d', 'a.md'])
  })
})

describe('가져온 폴더', () => {
  it('가져오기 · 읽기 · 저장 · 저장소에 남기기', async () => {
    const { b, ws, save } = setup()
    const m = new FakeDir('수업자료')
    m.put('a.md', 'A')
    const info = await b.addRoot(asDir(m))
    expect(info).toMatchObject({ alias: '수업자료', folder: '수업자료', readOnly: false })
    expect(save).toHaveBeenCalledWith(ws)
    expect((await b.read('@수업자료/a.md')).text).toBe('A')
    const { mtime } = await b.read('@수업자료/a.md')
    await b.write('@수업자료/a.md', 'B', mtime)
    expect(m.text('a.md')).toBe('B')
  })
  it('겹치는 폴더를 거부한다', async () => {
    const { root, b } = setup()
    const inner = await root.getDirectoryHandle('안쪽', { create: true })
    await expect(b.addRoot(asDir(inner))).rejects.toThrow('주 문서 폴더 안의 폴더')
    await expect(b.addRoot(asDir(root))).rejects.toThrow('주 문서 폴더 안의 폴더')
    const outer = new FakeDir('밖')
    Object.assign(root, { parent: outer })
    await expect(b.addRoot(asDir(outer))).rejects.toThrow('겹칩니다')
  })
  it('별칭 규칙', async () => {
    const { root, b } = setup()
    await b.addRoot(asDir(new FakeDir('A')))
    await expect(b.addRoot(asDir(new FakeDir('B')), { alias: 'a' })).rejects.toThrow('이미 쓰는 별칭')
    await expect(b.addRoot(asDir(new FakeDir('C')), { alias: 'x/y' })).rejects.toThrow('쓸 수 없습니다')
    root.put('@D/x.md', 'x')
    await expect(b.addRoot(asDir(new FakeDir('D')))).rejects.toThrow('그 별칭은')
    expect((await b.addRoot(asDir(new FakeDir('A')))).alias).toBe('A-2')
  })
  it('권한을 거절하면 가져오지 않는다', async () => {
    const { b, ws } = setup()
    const m = new FakeDir('M')
    m.permission = 'denied'
    await expect(b.addRoot(asDir(m))).rejects.toThrow('허용하지 않았습니다')
    expect(ws.mounts).toEqual([])
  })
  it('읽기 전용이면 쓰기를 모두 거부하고, 끄면 된다', async () => {
    const { b } = setup()
    const m = new FakeDir('M')
    m.put('a.md', 'A')
    await b.addRoot(asDir(m), { readOnly: true })
    const { mtime } = await b.read('@M/a.md')
    await expect(b.write('@M/a.md', 'B', mtime)).rejects.toThrow('읽기 전용')
    await expect(b.mkdir('@M/d')).rejects.toThrow('읽기 전용')
    await expect(b.rename('@M/a.md', '@M/b.md')).rejects.toThrow('읽기 전용')
    await expect(b.remove('@M/a.md')).rejects.toThrow('읽기 전용')
    expect(m.text('a.md')).toBe('A')
    await b.setRootReadOnly('M', false)
    await b.write('@M/a.md', 'B', mtime)
    expect(m.text('a.md')).toBe('B')
  })
  it('쓰기 권한을 거절하면 읽기 전용을 끄지 않는다', async () => {
    const { b } = setup()
    const m = new FakeDir('M')
    await b.addRoot(asDir(m), { readOnly: true })
    m.permission = 'denied'
    await expect(b.setRootReadOnly('M', false)).rejects.toThrow('허용하지 않았습니다')
    expect((await b.roots()).mounts[0].readOnly).toBe(true)
  })
  it('해제하면 최근 목록으로 가고, 다시 가져오거나 지울 수 있다', async () => {
    const { b } = setup()
    const m = new FakeDir('M')
    m.put('a.md', 'A')
    await b.addRoot(asDir(m), { readOnly: true })
    await b.removeRoot('M')
    expect((await b.roots()).mounts).toEqual([])
    expect((await b.roots()).recent).toEqual([{ alias: 'M', folder: 'M', readOnly: true, path: null, file: false }])
    await expect(b.read('@M/a.md')).rejects.toThrow('가져온 폴더가 없습니다')
    expect(m.text('a.md')).toBe('A')
    await b.restoreRoot('M')
    expect((await b.roots()).recent).toEqual([])
    expect((await b.roots()).mounts[0]).toMatchObject({ alias: 'M', readOnly: true })
    await b.removeRoot('M')
    await b.forgetRoot('M')
    expect((await b.roots()).recent).toEqual([])
  })
  it('가져온 폴더 자체에는 쓸 수 없다', async () => {
    const { b } = setup()
    await b.addRoot(asDir(new FakeDir('M')))
    await expect(b.write('@M', 'x', null)).rejects.toThrow('자체에는')
  })
})

describe('파일 하나 가져오기 (DESIGN §28)', () => {
  /** 다른 곳에 있는 폴더의 파일 */
  const elsewhere = (name = '제출.md', text = '# 제출\n') => {
    const d = new FakeDir('수강생')
    const f = d.put(name, text)
    d.put('옆.md', '옆')
    return { d, f }
  }

  it('별칭은 확장자를 뗀 이름, 트리에는 그 파일 하나', async () => {
    const { b } = setup()
    const { f } = elsewhere()
    const info = await b.addRoot(asFile(f))
    expect(info).toMatchObject({ alias: '제출', folder: '제출.md', file: true, readOnly: false })
    const t = await b.tree()
    expect(t.mounts[0]).toMatchObject({ alias: '제출', file: true, error: null })
    expect(flat(t.mounts[0].entries)).toEqual(['@제출/제출.md'])
  })

  it('읽고 저장한다 — 바이트 · 낙관적 잠금은 폴더와 같다', async () => {
    const { b } = setup()
    const { d, f } = elsewhere('a.tsv', 'x\r\n')
    await b.addRoot(asFile(f))
    const r = await b.read('@a/a.tsv')
    expect(r.text).toBe('x\r\n')
    await b.write('@a/a.tsv', 'y\r\n', r.mtime)
    expect(d.text('a.tsv')).toBe('y\r\n')
    await expect(b.write('@a/a.tsv', 'z', r.mtime)).rejects.toBeInstanceOf(ConflictError)
  })

  it('옆 파일은 읽지 못하고, 새 파일 · 폴더 · 이름 바꾸기 · 지우기는 거부한다', async () => {
    const { b } = setup()
    const { d, f } = elsewhere()
    await b.addRoot(asFile(f))
    await expect(b.read('@제출/옆.md')).rejects.toThrow()
    await expect(b.write('@제출/새.md', 'x', null)).rejects.toThrow('파일 하나만 가져온 곳')
    await expect(b.mkdir('@제출/d')).rejects.toThrow('파일 하나만 가져온 곳')
    await expect(b.rename('@제출/제출.md', '@제출/b.md')).rejects.toThrow('파일 하나만 가져온 곳')
    await expect(b.remove('@제출/제출.md')).rejects.toThrow('파일 하나만 가져온 곳')
    expect(d.names()).toEqual(['옆.md', '제출.md'])
  })

  it('읽기 전용이면 저장도 거부한다', async () => {
    const { b } = setup()
    const { f } = elsewhere()
    await b.addRoot(asFile(f), { readOnly: true })
    const { mtime } = await b.read('@제출/제출.md')
    await expect(b.write('@제출/제출.md', 'x', mtime)).rejects.toThrow('읽기 전용으로 가져온 파일')
  })

  it('여는 형식이 아니거나 · 이미 열린 곳 안이거나 · 같은 파일을 또 가져오면 거부한다', async () => {
    const { root, b } = setup()
    await expect(b.addRoot(asFile(elsewhere('그림.png').f))).rejects.toThrow('여는 문서 형식이 아닙니다')
    await expect(b.addRoot(asFile(root.put('docs/a.md', 'a')))).rejects.toThrow('주 문서 폴더 안의 파일')
    const { f } = elsewhere()
    await b.addRoot(asFile(f))
    await expect(b.addRoot(asFile(f), { alias: '또' })).rejects.toThrow('이미 가져온 파일')
  })

  it('가져온 파일이 든 폴더는 겹친다 — 폴더를 가져오려면 파일을 먼저 해제한다', async () => {
    const { b } = setup()
    const { d, f } = elsewhere()
    await b.addRoot(asFile(f))
    await expect(b.addRoot(asDir(d))).rejects.toThrow('겹칩니다')
    await b.removeRoot('제출')
    expect((await b.roots()).recent[0]).toMatchObject({ alias: '제출', file: true })
    expect((await b.addRoot(asDir(d))).alias).toBe('수강생')
  })

  it('해제한 파일을 최근 목록에서 다시 가져온다', async () => {
    const { b } = setup()
    const { f } = elsewhere()
    await b.addRoot(asFile(f), { readOnly: true })
    await b.removeRoot('제출')
    await b.restoreRoot('제출')
    expect((await b.roots()).mounts[0]).toMatchObject({ alias: '제출', file: true, readOnly: true })
  })

  it('상세 경로는 파일의 전체 경로 — 탐색기 · 경로 복사에 그대로 쓴다', async () => {
    const { b } = setup()
    const { f } = elsewhere()
    await expect(b.addRoot(asFile(f), { path: 'D:\\수강생\\다른.md' })).rejects.toThrow('"제출.md"')
    await b.addRoot(asFile(f), { path: 'D:\\수강생\\제출.md' })
    expect(b.localPath('@제출/제출.md').full).toBe('D:\\수강생\\제출.md')
  })

  it('pathOf — 이미 열린 곳 안의 항목이면 그 앱 경로', async () => {
    const { root, b } = setup()
    const inPrimary = root.put('docs/a.md', 'a')
    const m = new FakeDir('M')
    const inMount = m.put('x/b.md', 'b')
    await b.addRoot(asDir(m))
    const { f } = elsewhere()
    await b.addRoot(asFile(f))
    expect(await b.pathOf(asFile(inPrimary))).toBe('docs/a.md')
    expect(await b.pathOf(asDir(root.at('docs') as FakeDir))).toBe('docs')
    expect(await b.pathOf(asFile(inMount))).toBe('@M/x/b.md')
    expect(await b.pathOf(asDir(m))).toBe('@M')
    expect(await b.pathOf(asFile(f))).toBe('@제출/제출.md')
    expect(await b.pathOf(asFile(elsewhere('다른.md').f))).toBeNull()
  })
})

describe('변경 감지', () => {
  class FakeObserver {
    static all: FakeObserver[] = []
    observed: unknown = null
    disconnected = false
    constructor(public cb: (records: FileSystemChangeRecord[], ob: FileSystemObserver) => void) { FakeObserver.all.push(this) }
    async observe(h: unknown) { this.observed = h }
    disconnect() { this.disconnected = true }
    fire(type: FileSystemChangeRecord['type'], segs: string[], from: string[] | null = null) {
      this.cb([{ type, relativePathComponents: segs, relativePathMovedFrom: from, root: this.observed as FileSystemHandle }], this as unknown as FileSystemObserver)
    }
  }
  const Observer = FakeObserver as unknown as typeof FileSystemObserver

  beforeEach(() => { vi.useFakeTimers(); FakeObserver.all = [] })
  afterEach(() => { vi.useRealTimers() })

  function start() {
    const s = setup(Observer)
    const events: ChangeEvent[] = []
    const stop = s.b.subscribe((e) => events.push(e))
    return { ...s, events, stop, ob: FakeObserver.all[0] }
  }

  it('수정은 change, 생성·삭제는 rename', async () => {
    const { ob, events } = start()
    ob.fire('modified', ['a.md'])
    ob.fire('appeared', ['d', 'b.md'])
    ob.fire('disappeared', ['c.md'])
    await vi.advanceTimersByTimeAsync(200)
    expect(events).toEqual([
      { type: 'change', event: 'change', path: 'a.md' },
      { type: 'change', event: 'rename', path: 'd/b.md' },
      { type: 'change', event: 'rename', path: 'c.md' },
    ])
  })
  it('저장 한 번에 몰려오는 이벤트를 하나로 뭉친다', async () => {
    const { ob, events } = start()
    for (let i = 0; i < 4; i++) ob.fire('modified', ['a.md'])
    await vi.advanceTimersByTimeAsync(200)
    expect(events).toHaveLength(1)
  })
  it('생성 뒤 수정이 와도 트리를 다시 읽게 rename 을 유지한다', async () => {
    const { ob, events } = start()
    ob.fire('appeared', ['a.md'])
    ob.fire('modified', ['a.md'])
    await vi.advanceTimersByTimeAsync(200)
    expect(events).toEqual([{ type: 'change', event: 'rename', path: 'a.md' }])
  })
  it('이동은 양쪽 경로 모두 알린다', async () => {
    const { ob, events } = start()
    ob.fire('moved', ['b.md'], ['a.md'])
    await vi.advanceTimersByTimeAsync(200)
    expect(events.map((e) => e.path).sort()).toEqual(['a.md', 'b.md'])
  })
  it('임시 파일 · 숨김 · node_modules 는 무시한다', async () => {
    const { ob, events } = start()
    ob.fire('appeared', ['a.md.crswap'])
    ob.fire('modified', ['.git', 'index'])
    ob.fire('modified', ['node_modules', 'x', 'a.md'])
    await vi.advanceTimersByTimeAsync(200)
    expect(events).toEqual([])
  })
  it('무엇이 바뀌었는지 모르면 rescan, 오류면 다시 감시', async () => {
    const { ob, events } = start()
    ob.fire('unknown', [])
    expect(events).toEqual([{ type: 'change', event: 'rescan', path: '' }])
    ob.fire('errored', [])
    expect(ob.disconnected).toBe(true)
    expect(FakeObserver.all).toHaveLength(2)
  })
  it('가져온 폴더는 @별칭 경로로, Unity 폴더는 무시', async () => {
    const { b, events } = start()
    await b.addRoot(asDir(new FakeDir('M')))
    events.length = 0
    const ob = FakeObserver.all[FakeObserver.all.length - 1]
    ob.fire('modified', ['a.md'])
    ob.fire('modified', ['Library', 'a.md'])
    await vi.advanceTimersByTimeAsync(200)
    expect(events).toEqual([{ type: 'change', event: 'change', path: '@M/a.md' }])
    await b.removeRoot('M')
    expect(ob.disconnected).toBe(true)
  })
  it('파일 하나만 가져온 곳은 그 파일을 보고, 바뀌면 그 파일의 경로로 알린다', async () => {
    const { b, events } = start()
    const d = new FakeDir('수강생')
    const f = d.put('제출.md', 'x')
    await b.addRoot(asFile(f))
    events.length = 0
    const ob = FakeObserver.all[FakeObserver.all.length - 1]
    expect(ob.observed).toBe(f)
    ob.fire('modified', [])
    await vi.advanceTimersByTimeAsync(200)
    expect(events).toEqual([{ type: 'change', event: 'change', path: '@제출/제출.md' }])
  })
  it('구독을 다 끊으면 감시도 끝난다', () => {
    const { ob, stop } = start()
    stop()
    expect(ob.disconnected).toBe(true)
  })
  it('감지 API 가 없으면 주기적으로 다시 확인한다', async () => {
    const s = setup(null)
    const events: ChangeEvent[] = []
    const stop = s.b.subscribe((e) => events.push(e))
    expect(s.b.watching()).toBe(false)
    await vi.advanceTimersByTimeAsync(5000)
    expect(events).toEqual([{ type: 'change', event: 'rescan', path: '' }])
    stop()
  })
})

describe('별칭 · 상세 경로', () => {
  it('넣기 전에는 폴더 이름만 알고 전체 경로는 모른다', () => {
    const { b } = setup()
    expect(b.rootDetail(null)).toEqual({ alias: null, folder: 'Docs', label: 'Docs', path: null })
    expect(b.localPath('a/b.md').full).toBeNull()
  })
  it('주 폴더: 별칭과 경로를 저장하고 앱 경로를 전체 경로로 바꾼다', async () => {
    const { ws, save, b } = setup()
    await b.updateRoot(null, { label: 'SagaDocs 모음', path: '"C:/GitHub/Docs/"' })
    expect(ws).toMatchObject({ label: 'SagaDocs 모음', path: 'C:\\GitHub\\Docs' })
    expect(save).toHaveBeenCalled()
    expect(b.rootDetail(null).label).toBe('SagaDocs 모음')
    expect(b.localPath('').full).toBe('C:\\GitHub\\Docs')
    expect(b.localPath('00-jay/saga').full).toBe('C:\\GitHub\\Docs\\00-jay\\saga')
  })
  it('비우면 지운다', async () => {
    const { ws, b } = setup()
    await b.updateRoot(null, { label: '별칭', path: 'C:\\Docs' })
    await b.updateRoot(null, { label: '', path: '' })
    expect(ws.label).toBeUndefined()
    expect(ws.path).toBeUndefined()
    expect(b.rootDetail(null).label).toBe('Docs')
  })
  it('고른 폴더와 끝 이름이 다른 경로는 저장하지 않는다', async () => {
    const { ws, b } = setup()
    await expect(b.updateRoot(null, { path: 'C:\\다른폴더' })).rejects.toThrow('"Docs"')
    expect(ws.path).toBeUndefined()
  })
  it('가져온 폴더: 경로로 시작해 해제 · 복원 뒤에도 남고, 별칭은 바뀌지 않는다', async () => {
    const { b } = setup()
    const m = new FakeDir('M')
    await b.addRoot(asDir(m), { alias: '자료', path: 'D:\\자료\\M' })
    expect(b.localPath('@자료/a/b.md').full).toBe('D:\\자료\\M\\a\\b.md')
    expect(b.localPath('@자료').full).toBe('D:\\자료\\M')
    await b.updateRoot('자료', { label: '무시', path: 'E:\\M' })
    expect(b.rootDetail('자료')).toMatchObject({ label: '@자료', path: 'E:\\M' })
    await b.removeRoot('자료')
    expect((await b.roots()).recent[0].path).toBe('E:\\M')
    await b.restoreRoot('자료')
    expect((await b.roots()).mounts[0].path).toBe('E:\\M')
  })
  it('가져올 때 경로가 틀리면 가져오지 않는다', async () => {
    const { ws, b } = setup()
    await expect(b.addRoot(asDir(new FakeDir('M')), { path: 'D:\\N' })).rejects.toThrow('"M"')
    expect(ws.mounts).toEqual([])
  })
  it('주 폴더의 진짜 @폴더는 주 폴더 경로로 푼다', async () => {
    const { b } = setup()
    await b.updateRoot(null, { path: 'C:\\Docs' })
    expect(b.localPath('@진짜/a.md').full).toBe('C:\\Docs\\@진짜\\a.md')
  })
})

describe('이미지', () => {
  it('허용한 형식만 주소로 준다', async () => {
    const { root, b } = setup()
    root.put('a.png', new Uint8Array([1, 2]))
    root.put('a.md', 'x')
    expect(await b.rawUrl('a.png')).toMatch(/^blob:/)
    await expect(b.rawUrl('a.md')).rejects.toThrow('허용되지 않은')
  })
})

describe('그림 — writeBinary · copy · findFiles (DESIGN §65)', () => {
  it('writeBinary 는 바이트 그대로, 폴더는 만든다', async () => {
    const { root, b } = setup()
    await b.writeBinary('설계/assets/a.png', new Uint8Array([0x89, 0x50, 0x00, 0xff]))
    expect([...(root.at('설계/assets/a.png') as FakeFile).bytes]).toEqual([0x89, 0x50, 0x00, 0xff])
  })
  it('있는 파일은 덮어쓰지 않는다 (대소문자 무시)', async () => {
    const { root, b } = setup()
    root.put('assets/a.png', new Uint8Array([1]))
    await expect(b.writeBinary('assets/A.png', new Uint8Array([2]))).rejects.toThrow('이미 있습니다')
    expect([...(root.at('assets/a.png') as FakeFile).bytes]).toEqual([1])
  })
  it('읽기 전용으로 가져온 폴더 · 파일 하나만 가져온 곳에는 쓰지 않는다', async () => {
    const { ws, b } = setup()
    const m = new FakeDir('M')
    ws.mounts.push({ alias: 'M', handle: asDir(m), readOnly: true })
    await expect(b.writeBinary('@M/assets/a.png', new Uint8Array([1]))).rejects.toThrow('읽기 전용')
    expect(m.children).toHaveLength(0)
    const other = new FakeDir('밖')
    const f = other.put('제출.md', '')
    ws.mounts.push({ alias: '제출', handle: asFile(f), readOnly: false })
    await expect(b.writeBinary('@제출/assets/a.png', new Uint8Array([1]))).rejects.toThrow('파일 하나만')
    expect(other.names()).toEqual(['제출.md'])
  })
  it('copy 는 바이트 그대로 — 주 폴더 ↔ 가져온 폴더도, 읽기 전용 폴더에서 꺼내도, 대상이 있으면 거부', async () => {
    const { root, ws, b } = setup()
    const bytes = new Uint8Array([0xc7, 0xd1, 0x0d, 0x0a, 0x00])
    root.put('a/x.png', bytes)
    const m = new FakeDir('M')
    ws.mounts.push({ alias: 'M', handle: asDir(m), readOnly: false })
    await b.copy('a/x.png', '@M/assets/x.png')
    expect([...(m.at('assets/x.png') as FakeFile).bytes]).toEqual([...bytes])
    expect(root.at('a/x.png')).toBeDefined()
    await expect(b.copy('a/x.png', '@M/assets/x.png')).rejects.toThrow('이미 있습니다')
    // 원본이 읽기 전용으로 가져온 폴더여도 꺼낼 수 있다 (예전 경로에서 가져오기)
    const ro = new FakeDir('R')
    ro.put('old/y.png', bytes)
    ws.mounts.push({ alias: 'R', handle: asDir(ro), readOnly: true })
    await b.copy('@R/old/y.png', 'a/y.png')
    expect([...(root.at('a/y.png') as FakeFile).bytes]).toEqual([...bytes])
  })
  it('findFiles 는 연 폴더 전체에서 같은 이름 (대소문자 무시) — .git · node_modules 는 건너뛴다', async () => {
    const { root, ws, b } = setup()
    root.put('a/assets/x.png', 'A')
    root.put('X.PNG', 'B')
    root.put('node_modules/p/x.png', 'C')
    root.put('.hidden/x.png', 'D')
    const m = new FakeDir('M')
    m.put('deep/er/x.png', 'E')
    ws.mounts.push({ alias: 'M', handle: asDir(m), readOnly: true })
    expect((await b.findFiles('x.png')).sort()).toEqual(['@M/deep/er/x.png', 'X.PNG', 'a/assets/x.png'])
  })
})
