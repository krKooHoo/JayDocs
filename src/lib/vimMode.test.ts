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

  it('Ctrl+S · Ctrl+F · Ctrl+H · Ctrl+P 는 Vim 보다 먼저 (Mac 은 ⌘) — 기본값, 고르기는 vimKeys.test', () => {
    for (const code of ['KeyS', 'KeyF', 'KeyH', 'KeyP']) {
      expect(isAppKey(ev({ code, ctrlKey: true }), false)).toBe(true)
      expect(isAppKey(ev({ code, metaKey: true }), true)).toBe(true)
      expect(isAppKey(ev({ code, ctrlKey: true }), true)).toBe(false) // Mac 의 Ctrl+F 는 Vim 의 쪽 넘기기
    }
    expect(isAppKey(ev({ code: 'KeyD', ctrlKey: true }), false)).toBe(false) // Ctrl+D 는 Vim
  })

  it('그 밖의 전역 단축키도 늘 앱 키 — Mac 의 Option+글자, 글자를 기다리는 중의 키 (DESIGN §74)', () => {
    for (const mac of [false, true]) {
      // Mac 의 Option+1 은 key 가 `¡` — 자리(code)로 읽는다
      expect(isAppKey(ev({ code: 'Digit1', key: mac ? '¡' : '1', altKey: true }), mac)).toBe(true) // 1번째 탭
      expect(isAppKey(ev({ code: 'BracketRight', key: ']', altKey: true }), mac)).toBe(true) // 다음 탭
      expect(isAppKey(ev({ code: 'KeyW', key: 'w', altKey: true }), mac)).toBe(true) // 탭 닫기
      expect(isAppKey(ev({ code: 'Comma', key: ',', altKey: true }), mac)).toBe(true) // 뒤로
      expect(isAppKey(ev({ code: 'F6', key: 'F6' }), mac)).toBe(true)
      expect(isAppKey(ev({ code: 'KeyP', key: 'P', shiftKey: true, [mac ? 'metaKey' : 'ctrlKey']: true }), mac)).toBe(true) // 팔레트
      expect(isAppKey(ev({ code: 'KeyF', key: 'f', altKey: true, [mac ? 'metaKey' : 'ctrlKey']: true }), mac)).toBe(true) // 전체 검색
      expect(isAppKey(ev({ code: 'KeyS', key: 'S', shiftKey: true, [mac ? 'metaKey' : 'ctrlKey']: true }), mac)).toBe(true) // 모두 저장
      // 전역 명령이 아닌 키는 그대로 Vim · 편집기에게
      expect(isAppKey(ev({ code: 'KeyX', key: 'x', altKey: true }), mac)).toBe(false)
      expect(isAppKey(ev({ code: 'BracketRight', key: ']', ctrlKey: !mac, metaKey: mac }), mac)).toBe(false) // Ctrl+] — Vim 의 링크 따라가기
      expect(isAppKey(ev({ code: 'Escape', key: 'Escape' }), mac)).toBe(false)
      expect(isAppKey(ev({ code: 'KeyJ', key: 'j' }), mac)).toBe(false)
    }
    // 그냥 Ctrl+글자는 충돌 표대로 — Ctrl+B(트리)의 기본은 Vim, Mac 의 물리 Control+P 는 Vim 의 한 줄 위
    expect(isAppKey(ev({ code: 'KeyB', key: 'b', ctrlKey: true }), false)).toBe(false)
    expect(isAppKey(ev({ code: 'KeyP', key: 'p', ctrlKey: true }), true)).toBe(false)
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
