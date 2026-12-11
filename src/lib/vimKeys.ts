import { useSyncExternalStore } from 'react'

/**
 * Vim 키 충돌 표 (DESIGN §71) — 앱과 Vim 이 둘 다 뜻을 가진 `Ctrl+글자` 여덟을 키마다 앱 / Vim 중 어느 쪽이 받을지 고른다.
 * 한 곳에서 관리한다: 대화상자(`components/VimKeysDialog.tsx`) · 앱 키 판정(`lib/vimMode.ts` 의 `isAppKey`)이 이 표를 읽는다.
 *
 * - 키 다시 매핑 · `.vimrc` 는 하지 않는다 — 고르는 것은 "누가 받나" 뿐.
 * - `Ctrl+S` 저장 · `Ctrl+H` 바꾸기는 Vim 쪽 뜻이 없어 표 밖에서 늘 앱이다(`ALWAYS_APP`).
 * - 기본값은 §62 의 동작에 `Ctrl+P` 앱(F2)만 바뀐 것. 고른 것은 이 브라우저에 남긴다(`jaydocs.vim.keys`, 기본과 다른 키만).
 * - Mac 은 ⌘ (앱 키 판정이 ⌘ 를 본다).
 * - Vim 쪽 뜻은 `@replit/codemirror-vim-core` 0.1.0 의 기본 키맵. Insert 모드에서 Vim 이 받는 것은 `Ctrl+D`(내어쓰기) 하나라
 *   나머지 일곱은 Insert 에서 고른 쪽과 상관없이 앱으로 간다.
 */
export type VimKeySide = 'app' | 'vim'

export interface VimKeyRow {
  /** `KeyboardEvent.code` */
  code: string
  /** 키 글자 (`P`) — 표기는 `keyLabel` */
  key: string
  /** 앱이 받으면 */
  app: string
  /** Vim 이 받으면 (Normal · Visual) */
  vim: string
  /** Insert 모드에서도 Vim 이 받는 뜻 — 없으면 Insert 에서는 늘 앱 */
  vimInsert?: string
  /** 기본값 */
  def: VimKeySide
}

export const VIM_KEYS: readonly VimKeyRow[] = [
  { code: 'KeyP', key: 'P', app: '파일 검색', vim: '한 줄 위 (k)', def: 'app' },
  { code: 'KeyF', key: 'F', app: '찾기', vim: '한 쪽 아래', def: 'app' },
  { code: 'KeyB', key: 'B', app: '파일 트리 접기 / 펴기', vim: '한 쪽 위', def: 'vim' },
  { code: 'KeyD', key: 'D', app: '같은 단어 하나 더 선택', vim: '반 쪽 아래', vimInsert: '내어쓰기', def: 'vim' },
  { code: 'KeyV', key: 'V', app: '붙여넣기', vim: '블록 선택 (VISUAL BLOCK)', def: 'vim' },
  { code: 'KeyA', key: 'A', app: '모두 선택', vim: '커서의 숫자 +1', def: 'vim' },
  { code: 'KeyX', key: 'X', app: '잘라내기', vim: '커서의 숫자 −1', def: 'vim' },
  { code: 'KeyY', key: 'Y', app: '다시 실행', vim: '화면을 한 줄 위로', def: 'vim' },
]

/** 표 밖 — 늘 앱이 받는다 (저장 · 바꾸기. Vim 쪽 뜻이 없다) */
export const ALWAYS_APP: readonly string[] = ['KeyS', 'KeyH']

const STORE_KEY = 'jaydocs.vim.keys'
const ROW = new Map(VIM_KEYS.map((r) => [r.code, r]))

/** 저장된 글 → 기본과 다른 고르기만. 모르는 키 · 값 · 깨진 글은 버린다 */
export function parseVimKeys(raw: string | null): Map<string, VimKeySide> {
  const out = new Map<string, VimKeySide>()
  if (!raw) return out
  let obj: unknown
  try { obj = JSON.parse(raw) } catch { return out }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return out
  for (const [code, side] of Object.entries(obj as Record<string, unknown>)) {
    const row = ROW.get(code)
    if (row && (side === 'app' || side === 'vim') && side !== row.def) out.set(code, side)
  }
  return out
}

/** 기본과 다른 고르기 → 저장할 글. 모두 기본이면 null (지운다) */
export function serializeVimKeys(changed: ReadonlyMap<string, VimKeySide>): string | null {
  const obj: Record<string, VimKeySide> = {}
  for (const r of VIM_KEYS) {
    const side = changed.get(r.code)
    if (side && side !== r.def) obj[r.code] = side
  }
  return Object.keys(obj).length ? JSON.stringify(obj) : null
}

// ---- 상태 (이 브라우저)
let changed: Map<string, VimKeySide> | null = null
let appCodes: ReadonlySet<string> | null = null
const listeners = new Set<() => void>()

function load(): Map<string, VimKeySide> {
  if (!changed) {
    let raw: string | null = null
    try { raw = localStorage.getItem(STORE_KEY) } catch { /* 못 읽으면 기본값 */ }
    changed = parseVimKeys(raw)
  }
  return changed
}

/** 그 키를 지금 누가 받나 */
export function vimKeySide(code: string): VimKeySide {
  const row = ROW.get(code)
  if (!row) return ALWAYS_APP.includes(code) ? 'app' : 'vim'
  return load().get(code) ?? row.def
}

/** Vim 보다 먼저 앱이 받는 키(`code`) — 표 밖의 늘 앱인 키 + 표에서 앱을 고른 키. 바뀔 때만 다시 만든다 */
export function appKeyCodes(): ReadonlySet<string> {
  if (!appCodes) appCodes = new Set([...ALWAYS_APP, ...VIM_KEYS.filter((r) => vimKeySide(r.code) === 'app').map((r) => r.code)])
  return appCodes
}

function commit(next: Map<string, VimKeySide>) {
  changed = next
  appCodes = null
  try {
    const s = serializeVimKeys(next)
    if (s === null) localStorage.removeItem(STORE_KEY)
    else localStorage.setItem(STORE_KEY, s)
  } catch { /* 저장 못 해도 이 창에서는 된다 */ }
  for (const l of listeners) l()
}

export function setVimKeySide(code: string, side: VimKeySide) {
  const row = ROW.get(code)
  if (!row || vimKeySide(code) === side) return
  const next = new Map(load())
  if (side === row.def) next.delete(code)
  else next.set(code, side)
  commit(next)
}

/** 앱 ↔ Vim. 돌려주는 값은 새 쪽 */
export function toggleVimKeySide(code: string): VimKeySide {
  const side = vimKeySide(code) === 'app' ? 'vim' : 'app'
  setVimKeySide(code, side)
  return vimKeySide(code)
}

/** 모두 기본값으로 */
export function resetVimKeys() {
  if (load().size) commit(new Map())
}

/** 기본과 다른 키가 있나 */
export function vimKeysChanged(): boolean {
  return load().size > 0
}

export function onVimKeys(l: () => void): () => void {
  listeners.add(l)
  return () => { listeners.delete(l) }
}

/** 바뀔 때마다 새 값 — 화면이 구독한다 */
let version = 0
onVimKeys(() => { version++ })
export function useVimKeysVersion(): number {
  return useSyncExternalStore(onVimKeys, () => version)
}

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform)

/** 키 표기 — Windows `Ctrl+P`, Mac `⌘P` */
export function keyLabel(row: Pick<VimKeyRow, 'key'>, mac = isMac): string {
  return mac ? `⌘${row.key}` : `Ctrl+${row.key}`
}

/** 테스트용 — 모듈 상태를 처음으로 (구독자는 남긴다) */
export function _resetVimKeysForTest() {
  changed = null
  appCodes = null
}
