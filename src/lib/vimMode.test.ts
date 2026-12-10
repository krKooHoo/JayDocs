import { beforeEach, describe, expect, it } from 'vitest'
import { EditorState } from '@codemirror/state'
import { _resetVimForTest, isAppKey, loadVim, onVimMode, toggleVim, vimComp, vimExtension, vimModeLabel, vimOn, vimSave } from './vimMode'
import { baseExtensions } from './cm'

/** vitest 의 node 환경에는 localStorage 가 없다 — 이 파일에서만 흉내 */
const mem = new Map<string, string>()
;(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => { mem.set(k, String(v)) },
  removeItem: (k: string) => { mem.delete(k) },
}

beforeEach(() => {
  mem.clear()
  _resetVimForTest()
})

describe('Vim 모드 설정 (DESIGN §62)', () => {
  it('기본은 꺼짐, 저장된 값을 읽는다', () => {
    expect(vimOn()).toBe(false)
    mem.set('jaydocs.vim', '1')
    _resetVimForTest()
    expect(vimOn()).toBe(true)
  })

  it('켜고 끄면 저장하고 구독자에게 알린다 — 켤 때는 패키지를 불러온 뒤', async () => {
    let calls = 0
    const un = onVimMode(() => { calls++ })
    expect(await toggleVim()).toBe(true)
    expect(mem.get('jaydocs.vim')).toBe('1')
    expect(calls).toBe(1)
    expect(vimExtension()).not.toEqual([]) // 불러왔으니 바로 넣을 수 있다
    expect(await toggleVim()).toBe(false)
    expect(mem.get('jaydocs.vim')).toBe('0')
    expect(calls).toBe(2)
    expect(vimExtension()).toEqual([])
    un()
    await toggleVim()
    expect(calls).toBe(2)
  })

  it('패키지는 한 번만 만든다', async () => {
    const a = await loadVim()
    const b = await loadVim()
    expect(a).toBe(b)
  })
})

describe('편집기 확장', () => {
  it('baseExtensions 가 vimComp 를 넣는다 — 꺼져 있으면 비어 있다', () => {
    const st = EditorState.create({ doc: 'a', extensions: baseExtensions('a.md', { save: () => {} }) })
    expect(vimComp.get(st)).toEqual([])
  })

  it(':w 저장은 저장할 수 있는 편집기에만 있다', () => {
    let saved = 0
    const st = EditorState.create({ extensions: baseExtensions('a.txt', { save: () => { saved++ } }) })
    st.facet(vimSave)?.()
    expect(saved).toBe(1)
    const ro = EditorState.create({ extensions: baseExtensions('a.txt', { save: () => { saved++ }, readOnly: true }) })
    expect(ro.facet(vimSave)).toBeNull()
  })
})

describe('앱 키 · 모드 글자', () => {
  const ev = (init: Partial<KeyboardEvent>) => ({ code: '', ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...init }) as KeyboardEvent

  it('Ctrl+S · Ctrl+F · Ctrl+H 는 Vim 보다 먼저 (Mac 은 ⌘)', () => {
    for (const code of ['KeyS', 'KeyF', 'KeyH']) {
      expect(isAppKey(ev({ code, ctrlKey: true }), false)).toBe(true)
      expect(isAppKey(ev({ code, metaKey: true }), true)).toBe(true)
      expect(isAppKey(ev({ code, ctrlKey: true }), true)).toBe(false) // Mac 의 Ctrl+F 는 Vim 의 쪽 넘기기
    }
    expect(isAppKey(ev({ code: 'KeyD', ctrlKey: true }), false)).toBe(false) // Ctrl+D 는 Vim
    expect(isAppKey(ev({ code: 'KeyS', ctrlKey: true, shiftKey: true }), false)).toBe(false) // 모두 저장 — 전역
    expect(isAppKey(ev({ code: 'KeyF', ctrlKey: true, altKey: true }), false)).toBe(false) // 전체 검색 — 전역
  })

  it('모드 글자', () => {
    expect(vimModeLabel({ mode: 'normal' })).toBe('NORMAL')
    expect(vimModeLabel({ mode: 'insert' })).toBe('INSERT')
    expect(vimModeLabel({ mode: 'visual' })).toBe('VISUAL')
    expect(vimModeLabel({ mode: 'visual', subMode: 'linewise' })).toBe('VISUAL LINE')
    expect(vimModeLabel({ mode: 'visual', subMode: 'blockwise' })).toBe('VISUAL BLOCK')
    expect(vimModeLabel({ mode: 'replace' })).toBe('REPLACE')
    expect(vimModeLabel({})).toBe('NORMAL')
  })
})
