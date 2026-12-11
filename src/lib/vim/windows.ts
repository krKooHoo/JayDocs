import type { EditorView } from '@codemirror/view'
import { language } from '@codemirror/language'
import { runCommand } from '../commands'
import { foldAllSections, foldSectionAtCursor, toggleSectionAtCursor, unfoldAllSections, unfoldSectionAtCursor } from '../md/folding'
import { isAppWindow as appWindowState } from './tabNotice'

/**
 * Vim 명령 — 창 · 탭 · 접기 (DESIGN §70). Vim 패키지를 불러올 때 `vimMode.ts` 의 `buildExtension` 이 한 번 부른다(`registerWindowKeys`).
 * 앱 동작은 모두 명령 레지스트리(`runCommand`)로 — 키 · 팔레트와 같은 길이다.
 *
 * - 어디서나: `:vs` `:sp` 분할, `:q` 탭 닫기(저장 안 했으면 묻는다), `:wq` `:x` 저장하고 닫기, `:e` 파일 검색, `gt` `gT` `{n}gt` 탭.
 * - `.md` 편집기만: `zc` `zo` `za` `zM` `zR` 절 접기 · 펴기 (`md/folding.ts`). 다른 편집기에서는 아무것도 하지 않는다.
 * - 설치한 앱 창에서만: `Ctrl-w` 뒤의 `h` `j` `k` `l` `v` `s` `w` `W` `p` `c` `q` (Ctrl 을 누른 채여도 — `c` · `W` 빼고). 브라우저 탭에서는 브라우저가 `Ctrl+W` 로 탭을 먼저 닫는다.
 */
type VimModule = typeof import('@replit/codemirror-vim')
type VimCM = { cm6: EditorView }

/** 설치한 앱 창인가 — 판단은 `tabNotice.ts` 하나(브라우저 탭 알림과 같은 조건). 모르면(matchMedia 없음) 앱 창이 아닌 것으로 */
export function isAppWindow(): boolean {
  return appWindowState() === true
}

/** `:` 명령 — [이름, 줄임, 명령 id]. 줄임은 Vim 과 같다(`:vs` `:sp` `:q` `:x` `:e`) */
export const EX_COMMANDS: readonly [name: string, prefix: string, id: string][] = [
  ['vsplit', 'vs', 'split'],
  ['split', 'sp', 'splitDown'],
  ['quit', 'q', 'closeTab'],
  ['wq', 'wq', 'saveCloseTab'],
  ['xit', 'x', 'saveCloseTab'],
  ['edit', 'e', 'fileSearch'],
]

/** `Ctrl-w` 뒤의 글자 → 명령 id (설치한 앱 창에서만). Vim 대로 `h` 왼쪽 · `l` 오른쪽 */
export const WINDOW_KEYS: Readonly<Record<string, string>> = {
  h: 'focusPaneLeft',
  j: 'focusPaneDown',
  k: 'focusPaneUp',
  l: 'focusPaneRight',
  v: 'split',
  s: 'splitDown',
  w: 'nextPane',
  W: 'prevPane',
  p: 'focusOtherPane',
  c: 'closeTab',
  q: 'closeTab',
}

/**
 * Ctrl 을 누른 채 쳐도 같은 글자 — `Ctrl-w Ctrl-w` · `Ctrl-w Ctrl-h` … (Vim 대로, DESIGN §74). 대문자 `W` 는 짝이 없고,
 * `Ctrl-w Ctrl-c` 는 Vim 에서도 취소라 뺀다. 짝이 없으면 두 번째 `Ctrl+W` 를 아무도 막지 않아 앱 창이 닫힐 수 있었다
 */
export const WINDOW_CTRL_KEYS: readonly string[] = Object.keys(WINDOW_KEYS).filter((k) => /^[a-z]$/.test(k) && k !== 'c')

/** `gt`(dir 1) · `gT`(dir -1) 의 명령들. `{n}gt` 는 n번째 탭(1~9 — 그 너머는 없다), `{n}gT` 는 n번 앞으로 */
export function tabKeyCommands(dir: 1 | -1, repeat: number, explicit: boolean): string[] {
  if (dir > 0) return !explicit ? ['nextTab'] : repeat >= 1 && repeat <= 9 ? [`tab${repeat}`] : []
  return Array.from({ length: Math.max(1, repeat) }, () => 'prevTab')
}

/** `.md` 편집기인가 — 접기 키는 마크다운만 */
export function isMarkdownEditor(view: EditorView): boolean {
  return view.state.facet(language)?.name === 'markdown'
}

/**
 * 그 편집기의 탭에서 명령을 돌린다. Vim 이 키 · `:` 처리를 마친 뒤에(명령 줄이 닫히고 편집기에 포커스가 돌아온 뒤) —
 * 탭을 닫거나 다른 창으로 포커스를 옮겨도 Vim 이 사라진 편집기를 만지지 않게.
 * 활성 탭이 이 편집기의 탭이 아니면(키보드로만 옮겨 온 경우) 먼저 그 탭을 활성으로 한다.
 */
function runFrom(view: EditorView, ids: readonly string[], arg?: unknown) {
  const tabId = view.dom.closest<HTMLElement>('[data-tab-id]')?.dataset.tabId
  window.setTimeout(() => {
    if (tabId) runCommand('activateTab', tabId)
    for (const id of ids) runCommand(id, arg)
  }, 0)
}

const FOLDS: Record<string, (view: EditorView) => boolean> = {
  zc: foldSectionAtCursor,
  zo: unfoldSectionAtCursor,
  za: toggleSectionAtCursor,
  zM: foldAllSections,
  zR: unfoldAllSections,
}

let registered = false

/** Vim 에 창 · 탭 · 접기 명령을 넣는다. 매핑은 패키지 전체에 하나라 한 번만 */
export function registerWindowKeys(m: VimModule): void {
  if (registered) return
  registered = true
  const { Vim } = m

  for (const [name, prefix, id] of EX_COMMANDS) {
    Vim.defineEx(name, prefix, (cm, params) => {
      // `:e 이름` — 파일 검색 칸을 그 글자로 채운다. 다른 명령의 인자는 쓰지 않는다
      const arg = id === 'fileSearch' ? params.argString?.trim() || undefined : undefined
      runFrom((cm as unknown as VimCM).cm6, [id], arg)
    })
  }

  // gt · gT · {n}gt
  Vim.defineAction('jaydocsTab', (cm, a) => {
    const dir = (a as { dir?: 1 | -1 }).dir === -1 ? -1 : 1
    runFrom((cm as unknown as VimCM).cm6, tabKeyCommands(dir, a.repeat, !!a.repeatIsExplicit))
  })
  Vim.mapCommand('gt', 'action', 'jaydocsTab', { dir: 1 }, { context: 'normal' })
  Vim.mapCommand('gT', 'action', 'jaydocsTab', { dir: -1 }, { context: 'normal' })

  // zc · zo · za · zM · zR — .md 편집기만. 접힌 상태 기억(§52)은 MarkdownPane 이 접기 효과를 보고 남긴다
  Vim.defineAction('jaydocsFold', (cm, a) => {
    const view = (cm as unknown as VimCM).cm6
    const run = FOLDS[(a as { fold?: string }).fold ?? '']
    if (run && isMarkdownEditor(view)) run(view)
  })
  for (const k of Object.keys(FOLDS)) Vim.mapCommand(k, 'action', 'jaydocsFold', { fold: k }, { context: 'normal' })

  // Ctrl-w — 코어의 Normal `<C-w>`(아무것도 안 함)를 빼야 `<C-w>h` 같은 두 키가 이어진다(온전히 맞는 것이 먼저라 기다리지 않는다).
  // 브라우저 탭에서는 키가 페이지에 오기 전에 탭이 닫히므로, 와도 아무것도 하지 않는다
  Vim.unmap('<C-w>', 'normal')
  Vim.defineAction('jaydocsWindow', (cm, a) => {
    const id = WINDOW_KEYS[(a as { key?: string }).key ?? '']
    if (id && isAppWindow()) runFrom((cm as unknown as VimCM).cm6, [id])
  })
  for (const k of Object.keys(WINDOW_KEYS)) Vim.mapCommand(`<C-w>${k}`, 'action', 'jaydocsWindow', { key: k }, {})
  for (const k of WINDOW_CTRL_KEYS) Vim.mapCommand(`<C-w><C-${k}>`, 'action', 'jaydocsWindow', { key: k }, {})
}

/** 테스트용 */
export function _resetWindowKeysForTest() {
  registered = false
}
