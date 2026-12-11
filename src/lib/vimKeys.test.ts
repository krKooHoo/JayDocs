import { beforeEach, describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import {
  ALWAYS_APP, VIM_KEYS, _resetVimKeysForTest, appKeyCodes, keyLabel, onVimKeys, parseVimKeys, resetVimKeys, serializeVimKeys,
  setVimKeySide, toggleVimKeySide, vimKeySide, vimKeysChanged,
} from './vimKeys'
import { isAppKey } from './vimMode'

/** vitest 의 node 환경에는 localStorage 가 없다 — 이 파일에서만 흉내 */
const mem = new Map<string, string>()
;(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => { mem.set(k, String(v)) },
  removeItem: (k: string) => { mem.delete(k) },
}

beforeEach(() => {
  mem.clear()
  _resetVimKeysForTest()
})

const ev = (init: Partial<KeyboardEvent>) => ({ code: '', ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...init }) as KeyboardEvent
const ctrl = (code: string) => ev({ code, ctrlKey: true })

describe('Vim 키 충돌 표 (DESIGN §71)', () => {
  it('여덟 키 · 기본값은 §62 동작에 Ctrl+P 앱만 바뀐 것', () => {
    expect(VIM_KEYS.map((r) => r.key).join('')).toBe('PFBDVAXY')
    expect(VIM_KEYS.filter((r) => r.def === 'app').map((r) => r.key)).toEqual(['P', 'F'])
    for (const r of VIM_KEYS) {
      expect(r.code).toBe(`Key${r.key}`)
      expect(r.app && r.vim).toBeTruthy()
    }
    // Ctrl+S · Ctrl+H 는 표 밖에서 늘 앱
    expect(ALWAYS_APP).toEqual(['KeyS', 'KeyH'])
    expect(VIM_KEYS.some((r) => ALWAYS_APP.includes(r.code))).toBe(false)
  })

  it('Vim 쪽 뜻은 Vim 코어 기본 키맵에 있다 — Insert 문맥에서 받는 것은 Ctrl+D 하나', () => {
    const src = fs.readFileSync(path.resolve(__dirname, '../../node_modules/@replit/codemirror-vim-core/vim.js'), 'utf8')
    // 기본 키맵은 한 줄에 매핑 하나 — `{ keys: '<C-d>', …, context: 'insert' },`
    const maps = src.split('\n').flatMap((line) => {
      const m = /^\s*\{ keys: '<C-([a-z])>'/.exec(line)
      return m ? [{ key: m[1].toUpperCase(), context: /context: '(\w+)'/.exec(line)?.[1] ?? null }] : []
    })
    for (const r of VIM_KEYS) {
      expect(maps.some((m) => m.key === r.key && m.context !== 'insert'), `Normal 의 <C-${r.key.toLowerCase()}>`).toBe(true)
      expect(maps.some((m) => m.key === r.key && m.context === 'insert'), `Insert 의 <C-${r.key.toLowerCase()}>`).toBe(!!r.vimInsert)
    }
  })

  it('기본값 — Ctrl+P · Ctrl+F · Ctrl+S · Ctrl+H 가 앱 키', () => {
    expect([...appKeyCodes()].sort()).toEqual(['KeyF', 'KeyH', 'KeyP', 'KeyS'])
    expect(vimKeySide('KeyP')).toBe('app')
    expect(vimKeySide('KeyB')).toBe('vim')
    expect(vimKeySide('KeyS')).toBe('app')
    expect(vimKeysChanged()).toBe(false)
  })

  it('고르면 저장하고(기본과 다른 키만) 알린다 · 다시 읽는다', () => {
    let calls = 0
    const un = onVimKeys(() => { calls++ })
    setVimKeySide('KeyB', 'app')
    expect(toggleVimKeySide('KeyP')).toBe('vim')
    expect(JSON.parse(mem.get('jaydocs.vim.keys')!)).toEqual({ KeyP: 'vim', KeyB: 'app' })
    expect(calls).toBe(2)
    setVimKeySide('KeyB', 'app') // 같은 값 — 아무 일 없음
    expect(calls).toBe(2)
    _resetVimKeysForTest()
    expect(vimKeySide('KeyP')).toBe('vim')
    expect(vimKeySide('KeyB')).toBe('app')
    expect([...appKeyCodes()].sort()).toEqual(['KeyB', 'KeyF', 'KeyH', 'KeyS'])
    // 기본값으로 돌리면 그 키는 지운다, 모두 기본이면 저장 칸을 지운다
    setVimKeySide('KeyP', 'app')
    expect(JSON.parse(mem.get('jaydocs.vim.keys')!)).toEqual({ KeyB: 'app' })
    resetVimKeys()
    expect(mem.has('jaydocs.vim.keys')).toBe(false)
    expect(vimKeySide('KeyB')).toBe('vim')
    expect(calls).toBe(4)
    un()
  })

  it('표 밖 · 모르는 키는 고르지 못한다', () => {
    setVimKeySide('KeyS', 'vim')
    setVimKeySide('KeyQ', 'app')
    expect(vimKeySide('KeyS')).toBe('app')
    expect(appKeyCodes().has('KeyQ')).toBe(false)
    expect(mem.has('jaydocs.vim.keys')).toBe(false)
  })

  it('저장 글 읽기 — 깨진 글 · 모르는 키 · 기본과 같은 값은 버린다', () => {
    expect(parseVimKeys(null).size).toBe(0)
    expect(parseVimKeys('{').size).toBe(0)
    expect(parseVimKeys('[1]').size).toBe(0)
    expect([...parseVimKeys('{"KeyP":"vim","KeyF":"app","KeyS":"vim","KeyB":"x","KeyV":"app"}')]).toEqual([['KeyP', 'vim'], ['KeyV', 'app']])
    expect(serializeVimKeys(new Map([['KeyF', 'app']]))).toBeNull()
  })

  it('isAppKey — 고른 대로 (Ctrl+P 기본 앱, Ctrl+B 를 앱으로 고르면 앱)', () => {
    expect(isAppKey(ctrl('KeyP'), false)).toBe(true) // F2
    expect(isAppKey(ctrl('KeyB'), false)).toBe(false)
    expect(isAppKey(ctrl('KeyV'), false)).toBe(false)
    setVimKeySide('KeyB', 'app')
    setVimKeySide('KeyV', 'app')
    setVimKeySide('KeyP', 'vim')
    expect(isAppKey(ctrl('KeyB'), false)).toBe(true)
    expect(isAppKey(ctrl('KeyV'), false)).toBe(true)
    expect(isAppKey(ctrl('KeyP'), false)).toBe(false)
    // code 가 없으면(가상 키보드 · 자동화) 글자로
    expect(isAppKey(ev({ key: 'v', ctrlKey: true }), false)).toBe(true)
    expect(isAppKey(ev({ key: 'ㅍ', ctrlKey: true }), false)).toBe(false)
    // Shift · Alt 가 붙으면 늘 손대지 않는다 (Ctrl+Shift+P 팔레트 · Ctrl+Alt+F 전체 검색은 전역)
    expect(isAppKey(ev({ code: 'KeyB', ctrlKey: true, shiftKey: true }), false)).toBe(false)
    expect(isAppKey(ev({ code: 'KeyV', ctrlKey: true, altKey: true }), false)).toBe(false)
  })

  it('Mac 은 ⌘ — Ctrl 은 늘 Vim', () => {
    expect(isAppKey(ev({ code: 'KeyP', metaKey: true }), true)).toBe(true)
    expect(isAppKey(ev({ code: 'KeyP', ctrlKey: true }), true)).toBe(false)
    expect(isAppKey(ev({ code: 'KeyB', metaKey: true }), true)).toBe(false)
    setVimKeySide('KeyB', 'app')
    expect(isAppKey(ev({ code: 'KeyB', metaKey: true }), true)).toBe(true)
    expect(isAppKey(ev({ code: 'KeyB', ctrlKey: true }), true)).toBe(false)
    expect(keyLabel({ key: 'P' }, true)).toBe('⌘P')
    expect(keyLabel({ key: 'P' }, false)).toBe('Ctrl+P')
  })
})
