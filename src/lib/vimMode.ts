import { useSyncExternalStore } from 'react'
import { Compartment, Facet, type Extension } from '@codemirror/state'
import { EditorView, ViewPlugin } from '@codemirror/view'
import { commandByCombo } from './commands'
import { comboFromEvent } from './keys'
import { notifyError } from './notices'
import { appKeyCodes } from './vimKeys'

/**
 * Vim 모드 (DESIGN §62) — 모든 CodeMirror 편집기(.md 소스 · 하이브리드 · 분할, .txt, .json)에 `@replit/codemirror-vim` 을 켠다.
 * 기본은 꺼짐, 앱 전체에 하나, 이 브라우저에 남긴다(`jaydocs.vim`). 켜고 끄기는 팔레트 명령뿐(키 없음).
 *
 * - **켤 때만 불러온다**(원칙 2): 패키지는 `import()` 로 따로 청크가 된다. 꺼져 있으면 시작 시간 · 첫 번들에 0.
 * - 편집기마다 `vimComp` 하나를 키맵보다 앞에 둔다(`lib/cm.ts` 의 `baseExtensions`). 켜고 끌 때 열린 편집기 전부 `reconfigure` —
 *   커서 · 되돌리기 이력은 남는다(`MarkdownPane.tsx` 가 `onVimMode` 를 구독).
 * - 앱 키는 Vim 보다 먼저: `Ctrl+S` 저장 · `Ctrl+H` 바꾸기, 그리고 충돌 표(`lib/vimKeys.ts`, DESIGN §71)에서 앱을 고른 키(기본 `Ctrl+P` 파일 검색 ·
 *   `Ctrl+F` 찾기)는 Vim 의 뜻(`<C-p>` 한 줄 위 …) 대신 앱이 받는다. `:w` 도 저장. `Ctrl+Shift+P` · `Alt+1` 같은 전역 키도 Vim 을 건너뛴다(DESIGN §74).
 *   그 밖의 `Ctrl+` 키는 Normal 모드에서 Vim 의 뜻이다.
 * - 문서 상태 줄에 지금 모드(`VIM: NORMAL` …)를 보인다 — `useVimStatus(view)`.
 * - 대상이 아닌 것: 그리드 · 하이브리드 표 칸(textarea) · 대화상자 칸. 모두 CodeMirror 가 아니다.
 */
const KEY = 'jaydocs.vim'
let on: boolean | null = null
const listeners = new Set<() => void>()

export function vimOn(): boolean {
  if (on === null) { try { on = localStorage.getItem(KEY) === '1' } catch { on = false } }
  return on
}

function emit() { for (const l of listeners) l() }

export function onVimMode(l: () => void): () => void {
  listeners.add(l)
  return () => { listeners.delete(l) }
}

export function useVimMode(): boolean {
  return useSyncExternalStore(onVimMode, vimOn)
}

// ---- 지연 로드
type VimModule = typeof import('@replit/codemirror-vim')
type VimExtras = typeof import('./vim/extras')
let loaded: Extension | null = null
let loading: Promise<Extension> | null = null

/** 패키지를 불러와 편집기에 넣을 확장을 만든다. 한 번만 — 실패하면 다음에 다시 시도한다 */
export function loadVim(): Promise<Extension> {
  if (loaded) return Promise.resolve(loaded)
  // 패키지와 앱이 더한 것(`vim/extras.ts`)을 함께 — 둘 다 따로 청크
  loading ??= Promise.all([import('@replit/codemirror-vim'), import('./vim/extras')])
    .then(([m, x]) => (loaded = buildExtension(m, x)))
    .finally(() => { loading = null })
  return loading
}

/** 지금 편집기에 넣을 것 — 켜져 있고 불러왔으면 Vim, 아니면 없음. 켜져 있는데 아직이면 불러오기 시작하고, 다 되면 구독자에게 알린다 */
let loadWarned = false
export function vimExtension(): Extension {
  if (!vimOn()) return []
  if (loaded) return loaded
  loadVim().then(() => { if (vimOn()) emit() }, () => {
    // 켜진 채 시작했는데 불러오지 못했다(오프라인 · 캐시에 없음) — 편집기는 Vim 없이 열린다. 한 번만 알린다
    if (loadWarned) return
    loadWarned = true
    notifyError('Vim 모드를 불러오지 못했습니다 — 편집기는 보통 키로 열립니다. 네트워크를 확인하고 팔레트에서 다시 켜세요', { key: 'vim' })
  })
  return []
}

/**
 * 켜고 끈다. 켤 때는 패키지를 다 불러온 뒤에 바꾸고 알린다(불러오지 못하면 꺼진 채로 두고 거부한다).
 * 돌려주는 값은 새 상태.
 */
export async function toggleVim(): Promise<boolean> {
  // 불러오는 중이면 끝나기를 기다린 뒤 판단한다 — 두 번 누르면 켜고 끈 것이 된다
  if (loading) await loading.catch(() => {})
  const next = !vimOn()
  if (next) await loadVim()
  on = next
  try { localStorage.setItem(KEY, on ? '1' : '0') } catch { /* 저장 못 해도 이 창에서는 된다 */ }
  emit()
  return on
}

/** 편집기에 Vim 을 넣고 빼는 칸 — 편집기마다 하나, `baseExtensions` 맨 앞(키맵보다 앞) */
export const vimComp = new Compartment()

/** 이 편집기의 저장 — `:w` 가 부른다. 읽기 전용 편집기에는 없다 */
export const vimSave = Facet.define<() => void, (() => void) | null>({ combine: (v) => v[0] ?? null })

// ---- 상태 줄
const status = new WeakMap<EditorView, string>()
const statusListeners = new Set<() => void>()

function setStatus(view: EditorView, s: string | null) {
  if ((status.get(view) ?? null) === s) return
  if (s === null) status.delete(view)
  else status.set(view, s)
  for (const l of statusListeners) l()
}

/** Vim 이 알리는 모드 → 상태 줄 글자 */
export function vimModeLabel(e: { mode?: string; subMode?: string }): string {
  const mode = (e.mode || 'normal').toUpperCase()
  if (e.mode === 'visual' && e.subMode === 'linewise') return 'VISUAL LINE'
  if (e.mode === 'visual' && e.subMode === 'blockwise') return 'VISUAL BLOCK'
  return mode
}

/** 이 편집기의 Vim 모드(`NORMAL` · `INSERT` · `VISUAL` …). Vim 이 꺼져 있으면 null */
export function useVimStatus(view: EditorView | null): string | null {
  return useSyncExternalStore(
    (l) => { statusListeners.add(l); return () => { statusListeners.delete(l) } },
    () => (view ? status.get(view) ?? null : null),
  )
}

/**
 * Vim 보다 먼저 받는 앱 키 — Vim 만 건너뛰고 보통 길로 간다: 편집기 키맵(`lib/cm.ts` — 저장 · 찾기 · 바꾸기 · 모두 선택 · 같은 단어 더 ·
 * 다시 실행) → 전역 키 처리기(`Ctrl+P` 파일 검색 · `Ctrl+B` 트리, 읽기 전용의 `Ctrl+S`) → 브라우저 기본 동작(`Ctrl+V` 붙여넣기 · `Ctrl+X` 잘라내기).
 * 어느 키가 앱 키인지는 충돌 표(`lib/vimKeys.ts`, DESIGN §71)가 정한다 — 늘 `Ctrl+S` · `Ctrl+H`, 그 밖은 고른 대로(기본 `Ctrl+P` · `Ctrl+F`).
 * Mac 은 ⌘, 그 밖은 Ctrl.
 *
 * 그 밖의 전역 단축키(`Alt+1` · `Alt+]` · `Ctrl+Shift+P` · `F6` …)도 늘 앱 키다 (DESIGN §74). Vim 은 이런 키에 뜻이 없지만 그냥 넘기지도 않는다 —
 * Mac 의 Normal 에서는 `Option+글자` 를 삼키고(특수 문자가 들어가지 않게), 어디서나 `m` · `f` · `r` · `"` 처럼 글자를 기다리는 중이면 그 글자로 먹는다.
 * 그냥 `Ctrl+글자` 는 여기서 빼고 위의 충돌 표를 따른다 — Mac 의 물리 Control 키(`Control+P` = Vim 의 한 줄 위)도 그대로 Vim 에게.
 */
const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform)

export function isAppKey(
  e: Pick<KeyboardEvent, 'code' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'> & { key?: string },
  mac = isMac,
  keys: ReadonlySet<string> = appKeyCodes(),
): boolean {
  const mod = mac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey
  // 물리 키 자리(`KeyP`). 없으면(가상 키보드 · 자동화의 Ctrl+V) 글자에서 — 전역 키(`comboFromEvent`)와 같은 순서
  const code = e.code || (e.key && /^[a-z]$/i.test(e.key) ? `Key${e.key.toUpperCase()}` : '')
  if (mod && !e.altKey && !e.shiftKey && keys.has(code)) return true
  const combo = comboFromEvent({ key: e.key ?? '', code: e.code, ctrlKey: e.ctrlKey, metaKey: e.metaKey, altKey: e.altKey, shiftKey: e.shiftKey } as KeyboardEvent)
  return !!combo && !/^Ctrl\+[A-Z]$/.test(combo) && commandByCombo.has(combo)
}

/**
 * `Ctrl-w` 를 받고 다음 키를 기다리는 중 — 그 키는 앱 키라도 Vim 이 받는다. `Ctrl-w Ctrl-h` 에서 `Ctrl+H` 가 바꾸기 패널을 띄우고
 * `Ctrl-w` 가 남아 다음 `h` 와 이어지던 것, `Ctrl-w Ctrl-w` 의 두 번째 `Ctrl+W` 를 아무도 막지 않던 것을 막는다 (DESIGN §74)
 */
function windowKeyPending(vim: unknown): boolean {
  const buf = (vim as { inputState?: { keyBuffer?: unknown } } | undefined)?.inputState?.keyBuffer
  return Array.isArray(buf) && buf[buf.length - 1] === '<C-w>'
}

/** Vim 에게 주지 않을 keydown — 앱 키 처리기가 표시하고, Vim 이 키를 읽는 자리(`Vim.vimKeyFromEvent`)가 건너뛴다 */
const skipVim = new WeakSet<Event>()

/**
 * 처리기는 늘 false 를 돌려준다 — CodeMirror 는 처리기가 true 를 돌려주면 그 자리에서 preventDefault 해서, 편집기 키맵이 받지 않는 키가
 * 전역 키 처리기(막힌 키는 건너뛴다)에도 브라우저(붙여넣기 · 잘라내기)에도 가지 않는다(DESIGN §71 — 그래서 §62 의 `Ctrl+P` 가 Normal 에서 안 됐다).
 * 막지 않고 Vim 만 건너뛰게 표시해 두면 뒤의 처리기(편집기 키맵)와 전역 · 브라우저가 보통 때처럼 받는다.
 */
const appKeysFirst = EditorView.domEventHandlers({
  keydown(e) {
    if (isAppKey(e)) skipVim.add(e)
    return false
  },
})

function buildExtension(m: VimModule, x: VimExtras): Extension {
  // `:w` — 이 편집기의 저장. 저장할 수 없는 편집기(읽기 전용)에서는 아무것도 하지 않는다
  m.CodeMirror.commands.save = (cm: { cm6: EditorView }) => { cm.cm6.state.facet(vimSave)?.() }
  // 앱 키는 Vim 이 읽지 않는다 — 편집기의 keydown 이 Vim 키가 되는 자리는 이 하나다(어댑터의 handleKey). 키가 없으면 Vim 은 손대지 않고 넘긴다.
  // 다른 곳이 이 함수를 감싸도 사슬이 되게 지금 값을 감싼다. `Ctrl-w` 다음 키만은 앱 키라도 Vim 에게
  const readKey = m.Vim.vimKeyFromEvent
  m.Vim.vimKeyFromEvent = (e, vim) => (skipVim.has(e) && !windowKeyPending(vim) ? undefined : readKey(e, vim))
  x.registerWindowKeys(m) // 창 · 탭 · 접기 (DESIGN §70)
  x.installVimLinks(m) // `gf` · `gd` · 점프 목록 끝의 `Ctrl+O` · `Ctrl+I` (DESIGN §72)

  const statusPlugin = ViewPlugin.define((view) => {
    const cm = m.getCM(view)
    const onMode = (e: { mode?: string; subMode?: string }) => setStatus(view, vimModeLabel(e))
    cm?.on('vim-mode-change', onMode)
    setStatus(view, cm?.state.vim?.insertMode ? 'INSERT' : 'NORMAL')
    return { destroy() { cm?.off('vim-mode-change', onMode); setStatus(view, null) } }
  })

  x.noticeBrowserTab() // 브라우저 탭이면 Ctrl+W 가 탭을 닫는다고 한 번 (DESIGN §68 R5)

  return [
    appKeysFirst,
    m.vim(),
    x.vimIme(m), // 한글 상태의 Normal 키 · `:` 한글 이름 · 조합 중 Esc (DESIGN §68)
    statusPlugin, // vim() 뒤 — Vim 이 편집기에 붙인 뒤에 만들어진다
    x.vimGutter(m), // 마크 칸 · :set nu/rnu (DESIGN §69) — vim() 뒤
    EditorView.theme({
      '.cm-vim-panel': { backgroundColor: 'var(--panel)', color: 'var(--fg)', fontFamily: 'var(--mono)' },
      '.cm-vim-panel input': { color: 'var(--fg)', fontFamily: 'var(--mono)' },
      '.cm-fat-cursor': { background: 'var(--accent)', color: 'var(--bg)' },
      '&:not(.cm-focused) .cm-fat-cursor': { background: 'none', outline: '1px solid var(--accent)', color: 'transparent' },
    }),
  ]
}

/** 테스트용 — 모듈 상태를 처음으로 */
export function _resetVimForTest() {
  on = null
  listeners.clear()
}
