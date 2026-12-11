import { notify } from '../notices'
import { pwa } from '../pwa'

/**
 * 브라우저 탭에서 Vim 을 켜면 한 번 알린다 (DESIGN §68 R5).
 * 브라우저 탭에서는 `Ctrl+W` 를 브라우저가 먼저 가져가 탭을 닫는다 — Insert 의 단어 지우기(`Ctrl+W`)를 누르면 탭이 닫힌다.
 * 페이지가 막을 수 없으니 설치한 앱 창을 권한다. Mac 은 탭 닫기가 ⌘W 라 Vim 의 `Ctrl+W` 와 부딪히지 않아 알리지 않는다.
 * 이 브라우저에 한 번만(`jaydocs.vim.tabNotice`) — 알 것은 한 번 알면 된다.
 */
const KEY = 'jaydocs.vim.tabNotice'

type MatchMedia = (q: string) => { matches: boolean }

/** 설치한 앱 창인가 — 브라우저 탭이면 false, 알 수 없으면(테스트 · 오래된 브라우저) null */
export function isAppWindow(mm: MatchMedia | undefined = globalThis.matchMedia?.bind(globalThis)): boolean | null {
  if (!mm) return null
  return mm('(display-mode: standalone)').matches || mm('(display-mode: window-controls-overlay)').matches
}

/** 알릴까 — 브라우저 탭(앱 창이 아님이 확실할 때)이고, Mac 이 아니고, 아직 알리지 않았을 때 */
export function shouldNoticeTab(appWindow: boolean | null, mac: boolean, seen: boolean): boolean {
  return appWindow === false && !mac && !seen
}

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform)

/** Vim 이 이 창에서 처음 켜질 때 부른다(`vimMode.ts` 의 buildExtension) */
export function noticeBrowserTab(): void {
  let seen = false
  try { seen = localStorage.getItem(KEY) === '1' } catch { /* 저장소가 없으면 매번 알린다 */ }
  if (!shouldNoticeTab(isAppWindow(), isMac, seen)) return
  try { localStorage.setItem(KEY, '1') } catch { /* 이 창에서만 */ }
  notify('브라우저 탭에서는 Ctrl+W 가 탭을 닫습니다 — Vim Insert 의 단어 지우기(Ctrl+W)도요. Vim 은 설치한 앱 창에서 쓰기를 권합니다', {
    key: 'vim-tab',
    action: pwa.canInstall ? { label: '앱으로 설치', run: () => { void pwa.install() } } : undefined,
  })
}
