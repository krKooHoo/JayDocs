import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { EditorState } from '@codemirror/state'
import type { EditorView } from '@codemirror/view'
import { baseExtensions } from '../cm'
import { EX_COMMANDS, WINDOW_CTRL_KEYS, WINDOW_KEYS, isAppWindow, isMarkdownEditor, registerWindowKeys, tabKeyCommands } from './windows'

/** Vim 명령 — 창 · 탭 · 접기 (DESIGN §70). 키 처리 자체는 화면 확인(TESTCASES §64) — 여기는 표 · 판정 */

describe('gt · gT', () => {
  it('gt 다음 탭, {n}gt n번째 탭(1~9), gT · {n}gT 는 앞으로 n번', () => {
    expect(tabKeyCommands(1, 1, false)).toEqual(['nextTab'])
    expect(tabKeyCommands(1, 3, true)).toEqual(['tab3'])
    expect(tabKeyCommands(1, 12, true)).toEqual([])
    expect(tabKeyCommands(-1, 1, false)).toEqual(['prevTab'])
    expect(tabKeyCommands(-1, 2, true)).toEqual(['prevTab', 'prevTab'])
  })
})

describe('명령 표', () => {
  it(': 명령의 줄임은 이름의 앞부분', () => {
    for (const [name, prefix] of EX_COMMANDS) expect(name.startsWith(prefix), name).toBe(true)
  })
  it('Ctrl-w 는 Vim 대로 h 왼쪽 · l 오른쪽', () => {
    expect(WINDOW_KEYS.h).toBe('focusPaneLeft')
    expect(WINDOW_KEYS.l).toBe('focusPaneRight')
    expect(WINDOW_KEYS.j).toBe('focusPaneDown')
    expect(WINDOW_KEYS.k).toBe('focusPaneUp')
  })
  it('Ctrl 을 누른 채 친 짝도 있다 — Ctrl-w Ctrl-w 가 비면 두 번째 Ctrl+W 가 앱 창을 닫는다 (DESIGN §74). c 는 Vim 에서도 취소', () => {
    expect([...WINDOW_CTRL_KEYS].sort()).toEqual(['h', 'j', 'k', 'l', 'p', 'q', 's', 'v', 'w'])
  })
  it('부르는 명령은 모두 앱이 등록한다 (Workbench · App)', () => {
    const src = ['../../components/Workbench.tsx', '../../App.tsx'].map((f) => fs.readFileSync(path.resolve(__dirname, f), 'utf8')).join('\n')
    const ids = new Set([...EX_COMMANDS.map((c) => c[2]), ...Object.values(WINDOW_KEYS), 'nextTab', 'prevTab', 'activateTab'])
    for (const id of ids) expect(src.includes(`id: '${id}'`), id).toBe(true)
  })
})

describe('판정', () => {
  it('접기 키는 .md 편집기만', () => {
    const view = (p: string) => ({ state: EditorState.create({ doc: '# a\nb', extensions: baseExtensions(p) }) }) as unknown as EditorView
    expect(isMarkdownEditor(view('a.md'))).toBe(true)
    expect(isMarkdownEditor(view('a.txt'))).toBe(false)
    expect(isMarkdownEditor(view('a.json'))).toBe(false)
  })
  it('앱 창 판정 — matchMedia 가 없으면(브라우저 밖) 아니다', () => {
    expect(isAppWindow()).toBe(false)
  })
  it('패키지에 한 번 넣는다 — 두 번 불러도 탈이 없다', async () => {
    const m = await import('@replit/codemirror-vim')
    expect(() => { registerWindowKeys(m); registerWindowKeys(m) }).not.toThrow()
  })
})
