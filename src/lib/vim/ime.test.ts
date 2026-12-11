import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { EditorSelection, EditorState, Transaction, type SelectionRange, type TransactionSpec } from '@codemirror/state'
import { keymap } from '@codemirror/view'
import { defaultKeymap } from '@codemirror/commands'
import { hangulToKeys, isEscWhileComposing, rememberKey, translateExCommand, vimIme, withKeyPosition } from './ime'
import { isAppWindow, noticeBrowserTab, shouldNoticeTab } from './tabNotice'
import { dismissAllNotices, noticeList } from '../notices'

/**
 * Vim 한글 입력 · 반복 (DESIGN §68).
 *
 * vitest 는 node 라 DOM 이 없다 — EditorView 대신 실제 EditorState 를 든 가짜 view 에 패키지의 `CodeMirror` 어댑터를 붙이고,
 * vimPlugin.update 가 하는 일(onChange · onSelectionChange · onBeforeEndOperation)을 그대로 흉내 낸다.
 * 한글 조합은 CM6 가 DOM 조합을 읽어 낸 꼴의 트랜잭션(`input.type.compose`, 커서 앞 글자를 바꿔 씀)으로 흉내 낸다.
 */
type VimModule = typeof import('@replit/codemirror-vim')
let m: VimModule

beforeAll(async () => {
  m = await import('@replit/codemirror-vim')
  vimIme(m) // 패키지에 감싸 넣기(R1 · R3) — 앱에서는 buildExtension 이 부른다
})
beforeEach(() => { m.Vim.resetVimGlobalState_() })

function makeEditor(doc: string, cursor = 0) {
  const el = {
    addEventListener() {}, removeEventListener() {}, classList: { add() {}, remove() {} }, style: {},
    clientHeight: 0, clientWidth: 0, scrollTop: 0, scrollLeft: 0, getBoundingClientRect: () => ({ top: 0, left: 0, bottom: 0, right: 0, width: 0, height: 0 }),
  }
  // 가짜 view — 어댑터가 쓰는 것만
  const view: any = {
    state: EditorState.create({ doc, selection: { anchor: cursor }, extensions: [keymap.of(defaultKeymap)] }),
    dom: el, contentDOM: el, scrollDOM: el, hasFocus: true, defaultLineHeight: 16,
    focus() {}, measure() {}, requestMeasure() {}, coordsAtPos: () => null, posAtCoords: () => null,
    /** 줄 바꿈 없는 편집기의 위 · 아래 줄 (같은 글자 칸) */
    moveVertically(range: SelectionRange, forward: boolean) {
      const doc = view.state.doc, line = doc.lineAt(range.head), n = line.number + (forward ? 1 : -1)
      if (n < 1 || n > doc.lines) return range
      const to = doc.line(n)
      return EditorSelection.cursor(to.from + Math.min(range.head - line.from, to.length))
    },
    dispatch(...specs: (TransactionSpec | Transaction)[]) {
      const tr = specs[0] instanceof Transaction ? specs[0] : view.state.update(...(specs as TransactionSpec[]))
      const startState = view.state
      view.state = tr.state
      // vimPlugin.update 와 같은 차례
      if (tr.docChanged) cm.onChange({ changes: tr.changes, transactions: [tr], startState, state: tr.state })
      if (tr.selection) cm.onSelectionChange()
      if (cm.curOp && !cm.curOp.isVimOp) cm.onBeforeEndOperation()
    },
  }
  const cm: any = new m.CodeMirror(view)
  view.cm = cm
  cm.openDialog = undefined // node 에는 document 가 없다 — "recording @a" 같은 표시를 띄우지 않게
  m.Vim.enterVimMode(cm)
  return {
    cm,
    text: () => view.state.doc.toString() as string,
    line: () => view.state.doc.lineAt(view.state.selection.main.head).number as number,
    /** Vim 키를 차례로 (`<Esc>` 같은 이름 포함) */
    keys(s: string) { for (const k of s.match(/<[^>]+>|./gu) ?? []) m.Vim.handleKey(cm, k, 'user') },
    /**
     * 한글 상태에서 글자 키 하나 — Windows 입력기가 하는 일: keydown(`Process`, 자판 위치) 뒤에 패키지가 조합 글자를
     * `code` 없는 가짜 이벤트로 Vim 에 넘긴다(vimPlugin.handleKey → `Vim.vimKeyFromEvent` → `Vim.handleKey`)
     */
    imeKey(code: string, jamo: string, shiftKey = false) {
      rememberKey({ key: 'Process', code, shiftKey })
      const key = m.Vim.vimKeyFromEvent({ key: jamo } as KeyboardEvent, cm.state.vim)
      if (key) m.Vim.handleKey(cm, key, 'user')
    },
    /** 입력기가 커서 앞 `del` 글자를 `text` 로 바꿔 쓴다 — 조합 한 걸음 */
    compose(del: number, text: string, userEvent = 'input.type.compose') {
      const head = view.state.selection.main.head
      view.dispatch({ changes: { from: head - del, to: head, insert: text }, selection: { anchor: head - del + text.length }, userEvent })
    },
    /** 조합 없이 친 글 (영문) */
    type(text: string) {
      const head = view.state.selection.main.head
      view.dispatch({ changes: { from: head, insert: text }, selection: { anchor: head + text.length }, userEvent: 'input.type' })
    },
  }
}

describe('한글 상태의 Normal 키 — 자판 위치로 (DESIGN §68 R1)', () => {
  const fake = (key: string) => ({ key }) as KeyboardEvent
  const vim = () => ({ expectLiteralNext: false }) as never

  it('Process 키의 자판 위치를 가짜 이벤트에 채운다 — ㅓ 는 j, Shift+ㅎ 는 G', () => {
    rememberKey({ key: 'Process', code: 'KeyJ', shiftKey: false })
    expect(m.Vim.vimKeyFromEvent(fake('ㅓ'), vim())).toBe('j')
    rememberKey({ key: 'Process', code: 'KeyG', shiftKey: true })
    expect(m.Vim.vimKeyFromEvent(fake('ㅎ'), vim())).toBe('G')
    rememberKey({ key: 'Process', code: 'KeyR', shiftKey: true })
    expect(m.Vim.vimKeyFromEvent(fake('ㄲ'), vim())).toBe('R')
  })

  it('한 번만 쓰고, 다른 키가 오면 잊는다 — 진짜 keydown(code 가 있다)은 그대로', () => {
    rememberKey({ key: 'Process', code: 'KeyJ', shiftKey: false })
    expect(m.Vim.vimKeyFromEvent(fake('ㅓ'), vim())).toBe('j')
    expect(m.Vim.vimKeyFromEvent(fake('ㅓ'), vim())).toBe('ㅓ') // 이미 썼다 — 패키지 그대로(받을 키가 없다)
    rememberKey({ key: 'Process', code: 'KeyJ', shiftKey: false })
    rememberKey({ key: 'Escape', code: 'Escape', shiftKey: false })
    expect(m.Vim.vimKeyFromEvent(fake('ㅓ'), vim())).toBe('ㅓ')
    rememberKey({ key: 'Process', code: 'KeyJ', shiftKey: false })
    const real = { key: 'ㅕ', code: 'KeyU' }
    expect(withKeyPosition(real)).toBe(real)
    rememberKey({ key: 'Process', code: 'Digit1', shiftKey: false }) // 글자 키가 아니면 기억하지 않는다
    const digit: { key: string; code?: string } = { key: '1' }
    expect(withKeyPosition(digit)).toBe(digit)
  })

  it('편집기에서: ㅓ ㅓ 로 두 줄 아래, Shift+ㅎ 로 끝 줄, ㅇㅇ 로 줄 지우기', () => {
    const ed = makeEditor('하나\n둘\n셋\n넷\n다섯', 0)
    ed.imeKey('KeyJ', 'ㅓ')
    ed.imeKey('KeyJ', 'ㅓ')
    expect(ed.line()).toBe(3)
    ed.imeKey('KeyG', 'ㅎ', true)
    expect(ed.line()).toBe(5)
    ed.imeKey('KeyD', 'ㅇ')
    ed.imeKey('KeyD', 'ㅇ')
    expect(ed.text()).toBe('하나\n둘\n셋\n넷')
  })

  it('Shift+ㅁ(A) 로 줄 끝에 Insert, Shift+ㅍ(V) 로 Visual Line', () => {
    const ed = makeEditor('가나', 0)
    ed.imeKey('KeyA', 'ㅁ', true)
    expect(ed.cm.state.vim.insertMode).toBe(true)
    ed.keys('<Esc>')
    ed.imeKey('KeyV', 'ㅍ', true)
    expect(ed.cm.state.vim.visualLine).toBe(true)
  })
})

describe('`:` 명령 이름을 한글 자판으로 (DESIGN §68 R3)', () => {
  it('2벌식 자판 — 음절은 풀어서, 겹자모는 두 키, 된소리는 Shift', () => {
    expect(hangulToKeys('ㅈ')).toBe('w')
    expect(hangulToKeys('네')).toBe('sp')
    expect(hangulToKeys('ㅍ네ㅣㅑㅅ')).toBe('vsplit')
    expect(hangulToKeys('닭')).toBe('ekfr')
    expect(hangulToKeys('왜')).toBe('dho')
    expect(hangulToKeys('ㄲ')).toBe('R')
    expect(hangulToKeys('ab1')).toBe('ab1')
  })

  it('이름 자리만 바꾼다 — 범위 · 인자 · 찾을 글은 그대로', () => {
    expect(translateExCommand('ㅈ')).toBe('w')
    expect(translateExCommand('ㅈㅂ')).toBe('wq')
    expect(translateExCommand('ㅂ!')).toBe('q!')
    expect(translateExCommand('ㅌ')).toBe('x')
    expect(translateExCommand('ㅜㅐㅗ')).toBe('noh')
    expect(translateExCommand('%ㄴ/가/나/g')).toBe('%s/가/나/g')
    expect(translateExCommand("'<,'>ㅇ")).toBe("'<,'>d")
    expect(translateExCommand('10,$ㅇ')).toBe('10,$d')
    expect(translateExCommand('ㄷ 메모.md')).toBe('e 메모.md')
    expect(translateExCommand('ㄴㄷㅅ ㅜㅕ')).toBe('set ㅜㅕ') // 인자는 그대로 — 파일 이름 · 글일 수 있다
    expect(translateExCommand('sㅔ')).toBe('sp') // 치다가 바꾼 것도
  })

  it('영문 명령 · 검색 · 줄 번호는 그대로', () => {
    expect(translateExCommand('w')).toBe('w')
    expect(translateExCommand('s/ㄱ/ㄴ/')).toBe('s/ㄱ/ㄴ/')
    expect(translateExCommand('/가나')).toBe('/가나')
    expect(translateExCommand('12')).toBe('12')
    expect(translateExCommand('')).toBe('')
  })

  it('편집기에서: 바꾼 명령이 그대로 돈다 (:ㅇ = :d)', () => {
    const ed = makeEditor('하나\n둘', 0)
    m.Vim.handleEx(ed.cm, translateExCommand('ㅇ'))
    expect(ed.text()).toBe('둘')
  })
})

describe('조합 중 Esc (DESIGN §68 R4)', () => {
  const ev = (init: Partial<KeyboardEvent>) => ({ key: '', code: '', keyCode: 0, isComposing: false, ...init }) as KeyboardEvent

  it('Windows(Process + code Escape) · Mac(Escape + isComposing) · CM 이 조합 중이라 볼 때', () => {
    expect(isEscWhileComposing(ev({ key: 'Process', code: 'Escape', keyCode: 229, isComposing: true }), true)).toBe(true)
    expect(isEscWhileComposing(ev({ key: 'Escape', code: 'Escape', keyCode: 229, isComposing: true }), true)).toBe(true)
    expect(isEscWhileComposing(ev({ key: 'Escape', code: 'Escape', keyCode: 27 }), true)).toBe(true)
  })

  it('조합 중이 아닌 Esc · 조합 중의 다른 키는 아니다', () => {
    expect(isEscWhileComposing(ev({ key: 'Escape', code: 'Escape', keyCode: 27 }), false)).toBe(false) // Vim 이 직접 받는다
    expect(isEscWhileComposing(ev({ key: 'Process', code: 'KeyJ', keyCode: 229, isComposing: true }), true)).toBe(false)
  })
})

/** 2벌식으로 `나는` 을 칠 때 입력기가 하는 일: ㄴ → 나 → 난 → 나느 → 나는 */
function typeNaneun(ed: ReturnType<typeof makeEditor>) {
  ed.compose(0, 'ㄴ', 'input.type.compose.start')
  ed.compose(1, '나')
  ed.compose(1, '난')
  ed.compose(1, '나느')
  ed.compose(1, '는')
}

describe('한글 조합 뒤 . 반복 (DESIGN §68 R2, patches/)', () => {
  it('조합의 중간 글자는 기록하지 않는다 — . 이 같은 글만 넣는다', () => {
    const ed = makeEditor('', 0)
    ed.keys('i')
    typeNaneun(ed)
    ed.keys('<Esc>')
    expect(ed.text()).toBe('나는')
    ed.keys('.')
    expect(ed.text()).toBe('나나는는') // 커서(`는` 위) 앞에 한 번 더 — Vim 의 i 반복 (전에는 `나ㄴ나난나느는는`)
  })

  it('o 로 새 줄에 쓴 글도 . 이 그대로 되풀이한다', () => {
    const ed = makeEditor('첫 줄', 0)
    ed.keys('o')
    typeNaneun(ed)
    ed.keys('<Esc>.')
    expect(ed.text()).toBe('첫 줄\n나는\n나는')
  })

  it('영문과 섞어 써도 — 조합 아닌 입력은 전과 같다', () => {
    const ed = makeEditor('', 0)
    ed.keys('i')
    ed.type('a ')
    typeNaneun(ed)
    ed.type('!')
    ed.keys('<Esc>.')
    expect(ed.text()).toBe('a 나는a 나는!!')
  })

  it('". 레지스터도 마지막 결과만', () => {
    const ed = makeEditor('', 0)
    ed.keys('i')
    typeNaneun(ed)
    ed.keys('<Esc>')
    expect(m.Vim.getRegisterController().getRegister('.').toString()).toBe('나는')
  })

  it('조합이 이번 입력 앞의 글자를 바꿔 쓰면 그만큼 지우기(Backspace)로 기록한다', () => {
    // 입력기가 입력을 시작하기 전부터 있던 `나` 를 다시 조합해 `낙` 으로 — 기록된 글이 없으니 Backspace 하나 + `낙`
    const ed = makeEditor('나', 0)
    ed.keys('a')
    ed.compose(1, '낙')
    ed.keys('<Esc>')
    expect(ed.text()).toBe('낙')
    ed.keys('.') // `낙` 뒤에서 되풀이: Backspace(`낙` 을 지움) + `낙`
    expect(ed.text()).toBe('낙')
  })

  it('Vim 이 낸 편집(같은 표시를 단다)은 조합으로 보지 않는다 — Insert 매핑 jk', () => {
    // 패키지는 자기 편집에도 `input.type.compose` 를 단다(되돌리기 묶음). Insert 매핑이 친 `j` 를 지우는 편집을
    // 조합으로 읽으면 기록에서 두 번 빠진다(패키지가 따로 pop 한다)
    ;(globalThis as { window?: unknown }).window ??= globalThis // 매핑 대기 타이머가 window.setTimeout 을 쓴다
    m.Vim.map('jk', '<Esc>', 'insert')
    try {
      const ed = makeEditor('', 0)
      ed.keys('i')
      ed.type('a')
      ed.keys('j') // 매핑의 앞 글자 — Vim 이 받지 않아 그대로 입력된다
      ed.type('j')
      ed.keys('k') // 매핑 완성 — Vim 이 `j` 를 지우고 Normal 로
      expect(ed.text()).toBe('a')
      ed.keys('.')
      expect(ed.text()).toBe('aa')
    } finally {
      m.Vim.unmap('jk', 'insert')
    }
  })
})

describe('한글 조합 뒤 매크로 (DESIGN §68 R2)', () => {
  it('qa … q 로 기록한 매크로가 결과 글만 넣는다', () => {
    const ed = makeEditor('', 0)
    ed.keys('qaA')
    typeNaneun(ed)
    ed.keys('<Esc>q')
    expect(ed.text()).toBe('나는')
    ed.keys('@a')
    expect(ed.text()).toBe('나는나는') // 전에는 `나는ㄴ나난나느는`
  })
})

describe('브라우저 탭 알림 (DESIGN §68 R5)', () => {
  const mm = (modes: string[]) => (q: string) => ({ matches: modes.some((d) => q.includes(d)) })

  it('설치한 앱 창인지 — 모르면 null', () => {
    expect(isAppWindow(mm(['browser']))).toBe(false)
    expect(isAppWindow(mm(['standalone']))).toBe(true)
    expect(isAppWindow(mm(['window-controls-overlay']))).toBe(true)
    expect(isAppWindow(undefined)).toBeNull()
  })

  it('브라우저 탭 · Mac 아님 · 처음일 때만', () => {
    expect(shouldNoticeTab(false, false, false)).toBe(true)
    expect(shouldNoticeTab(true, false, false)).toBe(false)
    expect(shouldNoticeTab(null, false, false)).toBe(false)
    expect(shouldNoticeTab(false, true, false)).toBe(false) // Mac 의 탭 닫기는 ⌘W
    expect(shouldNoticeTab(false, false, true)).toBe(false)
  })

  it('한 번 알리고 기억한다', () => {
    const mem = new Map<string, string>()
    const g = globalThis as { localStorage?: unknown; matchMedia?: unknown }
    g.localStorage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, v) } }
    g.matchMedia = mm(['browser'])
    try {
      dismissAllNotices()
      noticeBrowserTab()
      noticeBrowserTab()
      const shown = noticeList().filter((n) => n.key === 'vim-tab')
      expect(shown).toHaveLength(1)
      expect(shown[0].text).toContain('Ctrl+W')
      expect(mem.get('jaydocs.vim.tabNotice')).toBe('1')
    } finally {
      dismissAllNotices()
      delete g.localStorage
      delete g.matchMedia
    }
  })
})
