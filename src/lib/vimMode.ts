import { useSyncExternalStore } from 'react'
import { Compartment, Facet, type Extension } from '@codemirror/state'
import { EditorView, ViewPlugin, runScopeHandlers } from '@codemirror/view'
import { notifyError } from './notices'

/**
 * Vim 모드 (DESIGN §62) — 모든 CodeMirror 편집기(.md 소스 · 하이브리드 · 분할, .txt, .json)에 `@replit/codemirror-vim` 을 켠다.
 * 기본은 꺼짐, 앱 전체에 하나, 이 브라우저에 남긴다(`jaydocs.vim`). 켜고 끄기는 팔레트 명령뿐(키 없음).
 *
 * - **켤 때만 불러온다**(원칙 2): 패키지는 `import()` 로 따로 청크가 된다. 꺼져 있으면 시작 시간 · 첫 번들에 0.
 * - 편집기마다 `vimComp` 하나를 키맵보다 앞에 둔다(`lib/cm.ts` 의 `baseExtensions`). 켜고 끌 때 열린 편집기 전부 `reconfigure` —
 *   커서 · 되돌리기 이력은 남는다(`MarkdownPane.tsx` 가 `onVimMode` 를 구독).
 * - 앱 키는 Vim 보다 먼저: `Ctrl+S` 저장 · `Ctrl+F` 찾기 · `Ctrl+H` 바꾸기는 Vim 의 뜻(`<C-f>` 쪽 넘기기 …) 대신 편집기 키맵이 받는다.
 *   `:w` 도 저장. `Ctrl+Shift+P` 같은 전역 키는 Vim 이 받지 않아 그대로 앱으로 간다. 그 밖의 `Ctrl+` 키는 Normal 모드에서 Vim 의 뜻이다.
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
let loaded: Extension | null = null
let loading: Promise<Extension> | null = null

/** 패키지를 불러와 편집기에 넣을 확장을 만든다. 한 번만 — 실패하면 다음에 다시 시도한다 */
export function loadVim(): Promise<Extension> {
  if (loaded) return Promise.resolve(loaded)
  loading ??= import('@replit/codemirror-vim').then((m) => (loaded = buildExtension(m))).finally(() => { loading = null })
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
 * Vim 보다 먼저 받는 앱 키 — 편집기 키맵(`lib/cm.ts`)에 그대로 넘긴다. 키맵이 받지 않으면(읽기 전용의 `Ctrl+S`) Vim 도 건너뛰어
 * 전역 키 처리기로 간다. Mac 은 ⌘, 그 밖은 Ctrl. Shift · Alt 가 붙은 조합은 Vim 이 받지 않으니 손대지 않는다.
 */
const APP_KEYS = new Set(['KeyS', 'KeyF', 'KeyH'])
const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform)

export function isAppKey(e: Pick<KeyboardEvent, 'code' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>, mac = isMac): boolean {
  const mod = mac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey
  return mod && !e.altKey && !e.shiftKey && APP_KEYS.has(e.code)
}

const appKeysFirst = EditorView.domEventHandlers({
  keydown(e, view) {
    if (!isAppKey(e)) return false
    if (runScopeHandlers(view, e, 'editor')) { e.preventDefault(); return true }
    // 편집기가 받지 않는 키 — Vim 에게도 주지 않고(true) 막지도 않는다(preventDefault 없음). 전역 키 처리기가 받는다
    return true
  },
})

function buildExtension(m: VimModule): Extension {
  // `:w` — 이 편집기의 저장. 저장할 수 없는 편집기(읽기 전용)에서는 아무것도 하지 않는다
  m.CodeMirror.commands.save = (cm: { cm6: EditorView }) => { cm.cm6.state.facet(vimSave)?.() }

  const statusPlugin = ViewPlugin.define((view) => {
    const cm = m.getCM(view)
    const onMode = (e: { mode?: string; subMode?: string }) => setStatus(view, vimModeLabel(e))
    cm?.on('vim-mode-change', onMode)
    setStatus(view, cm?.state.vim?.insertMode ? 'INSERT' : 'NORMAL')
    return { destroy() { cm?.off('vim-mode-change', onMode); setStatus(view, null) } }
  })

  return [
    appKeysFirst,
    m.vim(),
    statusPlugin, // vim() 뒤 — Vim 이 편집기에 붙인 뒤에 만들어진다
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
