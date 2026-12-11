import type { Extension } from '@codemirror/state'
import { ViewPlugin } from '@codemirror/view'

/**
 * Vim 과 한글 입력기 (DESIGN §68). 웹 페이지는 OS 입력기의 한/영을 읽지도 바꾸지도 못한다 — 대신 한글 상태로도 Vim 이 되게 한다.
 *
 * - R1 **Normal · Visual 키를 자판 위치로 읽는다.** Windows 한글 입력기는 keydown 의 `key` 를 `Process` 로 보내고, 패키지는 그 뒤에
 *   조합된 글자(`ㅓ`)를 `code` 없는 가짜 이벤트로 Vim 에 넘긴다. Vim 코어의 "한글 → `e.code`" 길이 비어 키가 삼켜졌다.
 *   Vim 보다 먼저 `Process` 키의 `code` · Shift 를 기억해 두고, 가짜 이벤트를 읽는 `Vim.vimKeyFromEvent` 에서 채운다.
 *   Shift 도 살아 `G` `A` `V` 가 된다. Insert 는 손대지 않는다(입력기 그대로).
 * - R3 `:` 명령 줄의 **명령 이름**을 한글 자판으로 쳐도 알아듣는다(`:ㅈ` = `:w`). 이름 자리만 — 범위 · 인자 · 찾을 글은 그대로.
 * - R4 Insert 에서 **조합 중 Esc 한 번**에 Normal 로. 조합 중 keydown 은 CodeMirror 가 모든 처리기에서 빼서(조합 중 키 무시) Vim 이
 *   Esc 를 못 받았다 — 두 번 눌러야 했다. 조합이 끝나 글자가 들어간 뒤에 Esc 를 보낸다.
 *
 * 패키지는 켤 때만 불러온다(DESIGN §62 V2) — 여기는 타입만 import 하고, 모듈은 `vimMode.ts` 의 `buildExtension` 이 넘긴다.
 */
type VimModule = typeof import('@replit/codemirror-vim')

// ---- 2벌식 자판: 한글 → 영문 키

/** 자모 → 그 자모를 치는 키 (겹자모는 두 키, 된소리 · ㅒ · ㅖ 는 Shift) */
const JAMO_KEYS: Record<string, string> = {
  ㄱ: 'r', ㄲ: 'R', ㄳ: 'rt', ㄴ: 's', ㄵ: 'sw', ㄶ: 'sg', ㄷ: 'e', ㄸ: 'E', ㄹ: 'f', ㄺ: 'fr', ㄻ: 'fa', ㄼ: 'fq', ㄽ: 'ft', ㄾ: 'fx',
  ㄿ: 'fv', ㅀ: 'fg', ㅁ: 'a', ㅂ: 'q', ㅃ: 'Q', ㅄ: 'qt', ㅅ: 't', ㅆ: 'T', ㅇ: 'd', ㅈ: 'w', ㅉ: 'W', ㅊ: 'c', ㅋ: 'z', ㅌ: 'x',
  ㅍ: 'v', ㅎ: 'g',
  ㅏ: 'k', ㅐ: 'o', ㅑ: 'i', ㅒ: 'O', ㅓ: 'j', ㅔ: 'p', ㅕ: 'u', ㅖ: 'P', ㅗ: 'h', ㅘ: 'hk', ㅙ: 'ho', ㅚ: 'hl', ㅛ: 'y', ㅜ: 'n',
  ㅝ: 'nj', ㅞ: 'np', ㅟ: 'nl', ㅠ: 'b', ㅡ: 'm', ㅢ: 'ml', ㅣ: 'l',
}
const CHO = [...'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ']
const JUNG = [...'ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ']
const JONG = ['', ...'ㄱㄲㄳㄴㄵㄶㄷㄹㄺㄻㄼㄽㄾㄿㅀㅁㅂㅄㅅㅆㅇㅈㅊㅋㅌㅍㅎ']

/** 한글(완성 음절 · 자모)을 2벌식 자판에서 친 영문 키로 (`네` → `sp`). 한글이 아닌 글자는 그대로 */
export function hangulToKeys(s: string): string {
  let out = ''
  for (const ch of s) {
    const i = ch.charCodeAt(0) - 0xac00
    if (i >= 0 && i < 11172) {
      const jong = JONG[i % 28]
      out += JAMO_KEYS[CHO[Math.floor(i / 588)]] + JAMO_KEYS[JUNG[Math.floor((i % 588) / 28)]] + (jong ? JAMO_KEYS[jong] : '')
    } else out += JAMO_KEYS[ch] ?? ch
  }
  return out
}

const HANGUL = /[ㄱ-ㅣ가-힣]/
/** 앞의 범위(`%` · `.,$` · `'<,'>` · 숫자) + 명령 이름(영문 · 한글이 섞여도) */
const EX_NAME = /^([\s:]*(?:[%*.$\d,;+\-\s]|'.)*)([A-Za-zㄱ-ㅣ가-힣]+)/

/**
 * `:` 명령 줄 — 명령 이름 자리의 한글만 영문 키로 바꾼다(`ㅈ` → `w`, `ㅈㅂ` → `wq`, `%ㄴ/가/나/` → `%s/가/나/`).
 * 범위 · 이름 뒤의 인자 · 찾을 글은 그대로다(파일 이름이나 찾는 글일 수 있다).
 */
export function translateExCommand(input: string): string {
  const m = EX_NAME.exec(input)
  if (!m || !HANGUL.test(m[2])) return input
  return m[1] + hangulToKeys(m[2]) + input.slice(m[0].length)
}

// ---- R1 자판 위치

/** 입력기가 가져간 마지막 키(`Process`) — 바로 뒤에 올 가짜 이벤트에 한 번만 쓴다 */
let lastProcess: { code: string; shiftKey: boolean } | null = null

/** 편집기의 keydown 마다, Vim 보다 먼저. 입력기가 가져간 글자 키만 남기고 그 밖의 키는 기억을 지운다 */
export function rememberKey(e: Pick<KeyboardEvent, 'key' | 'code' | 'shiftKey'>): void {
  lastProcess = e.key === 'Process' && /^Key[A-Z]$/.test(e.code) ? { code: e.code, shiftKey: e.shiftKey } : null
}

/**
 * 패키지가 입력기 글자로 만든 가짜 이벤트(`{ key: 'ㅓ' }`, `code` 없음)에 기억한 자판 위치를 채운다. 진짜 keydown(`code` 가 있다)은 그대로.
 * Vim 코어는 한글 글자를 `code` 의 끝 글자로 읽는다(`KeyJ` → `j`, Shift 면 `J`).
 */
export function withKeyPosition<E extends { code?: string; shiftKey?: boolean }>(e: E): E {
  const p = lastProcess
  if (!p || e.code !== undefined) return e
  lastProcess = null
  return { ...e, code: p.code, shiftKey: p.shiftKey }
}

// ---- R4 조합 중 Esc

/** 조합 중에 누른 Esc 인가 — Windows 는 `Process`(229) + `code: Escape`, Mac 은 `key: Escape` + `isComposing` */
export function isEscWhileComposing(e: Pick<KeyboardEvent, 'key' | 'code' | 'keyCode' | 'isComposing'>, composing: boolean): boolean {
  return (e.key === 'Escape' || e.code === 'Escape') && (e.isComposing || e.keyCode === 229 || composing)
}

/** 조합이 끝나기를 기다리는 한도 — 넘으면 포기한다(전처럼 Esc 를 한 번 더 누르면 된다) */
const ESC_WAIT_MS = 500

function imePlugin(m: VimModule) {
  return ViewPlugin.define((view) => {
    let escWaiting = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const cm = () => m.getCM(view)
    const fire = () => {
      clearTimeout(timer)
      if (!escWaiting) return
      escWaiting = false
      const c = cm()
      // 그사이 Vim 이 Esc 를 받았으면(조합이 먼저 끝난 경우) 이미 Normal 이다
      if (c?.state.vim?.insertMode) m.Vim.handleKey(c as never, '<Esc>', 'user')
    }
    // CodeMirror 의 처리기는 조합 중 keydown 을 건너뛴다 — DOM 에 직접, 캡처로 단다(Vim 처리기보다 먼저)
    const keydown = (e: KeyboardEvent) => {
      rememberKey(e)
      if (!isEscWhileComposing(e, view.composing) || !cm()?.state.vim?.insertMode) return
      escWaiting = true
      clearTimeout(timer)
      if (view.composing) timer = setTimeout(() => { escWaiting = false }, ESC_WAIT_MS) // compositionend 가 보낸다
      else timer = setTimeout(fire, 0) // 조합은 이미 끝났다 — 마지막 글자가 들어간 뒤에
    }
    // 마지막 글자는 compositionend 바로 뒤(마이크로태스크)에 문서에 들어간다 — 그다음에 Esc
    const compositionend = () => { if (escWaiting) { clearTimeout(timer); timer = setTimeout(fire, 0) } }
    view.contentDOM.addEventListener('keydown', keydown, true)
    view.contentDOM.addEventListener('compositionend', compositionend)
    return {
      destroy() {
        clearTimeout(timer)
        view.contentDOM.removeEventListener('keydown', keydown, true)
        view.contentDOM.removeEventListener('compositionend', compositionend)
      },
    }
  })
}

// ---- 설치

/** `:` 프롬프트인가 — 패키지의 makePrompt: div > span(':' 글 + input). `/` `?` 검색은 아니다 */
function isExPrompt(template: Element): boolean {
  return template.firstElementChild?.firstChild?.nodeValue === ':'
}

let installed = false

/**
 * 패키지에 한 번 감싸 넣고(R1 `vimKeyFromEvent` · R3 `:` 프롬프트), 편집기마다 붙일 확장(R1 키 기억 · R4 Esc)을 돌려준다.
 * 패키지 안의 코드는 고치지 않는다 — 공개 API(`Vim.vimKeyFromEvent`, `CodeMirror.prototype.openDialog`)를 감싼다.
 */
export function vimIme(m: VimModule): Extension {
  if (!installed) {
    installed = true
    const keyFromEvent = m.Vim.vimKeyFromEvent
    m.Vim.vimKeyFromEvent = (e, vim) => keyFromEvent(withKeyPosition(e), vim)
    const proto = m.CodeMirror.prototype
    const openDialog = proto.openDialog
    proto.openDialog = function (template, callback, options) {
      if (callback && isExPrompt(template)) {
        const close = callback
        callback = (input: string) => close(translateExCommand(input))
      }
      return openDialog.call(this, template, callback, options)
    }
  }
  return imePlugin(m)
}
