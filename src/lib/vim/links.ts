import type { EditorView } from '@codemirror/view'
import { runCommand } from '../commands'
import { mdViewPathOf } from '../viewPaths'
import { createJumpLists, linkArrival } from './jumpList'

type VimModule = typeof import('@replit/codemirror-vim')

/**
 * Normal 의 `gf` · `gd` · `Ctrl+]` = 커서의 링크 따라가기, `Ctrl+O` · `Ctrl+I`(`Tab`) 는 점프 목록의 처음 · 끝에서 앱의 뒤로 · 앞으로 (DESIGN §72 · §74).
 * `vimMode.ts` 의 `buildExtension` 이 패키지를 불러온 뒤 한 번 부른다.
 */
export function installVimLinks(m: VimModule) {
  const lists = createJumpLists()
  m.Vim.getVimGlobalState_().jumpList = lists.shared as never

  m.Vim.defineAction('jaydocsFollowLink', (cm) => {
    const from = cm.getCursor()
    runCommand('openLinkAtCursor') // 링크가 아니면 조용히
    const to = cm.getCursor()
    // 같은 문서의 제목으로 갔으면 Vim 의 점프로도 적는다 — Ctrl+O 로 링크 자리에 돌아온다
    if (to.line !== from.line || to.ch !== from.ch) lists.of(cm).add(cm, from, to)
  })
  // `Ctrl-]` 도 — Vim 의 도움말에서 링크(태그)로 가는 키 (DESIGN §74). 이 키가 없으면 Normal 에서 편집기의 들여쓰기가 돌았다
  for (const keys of ['gf', 'gd', '<C-]>']) m.Vim.mapCommand(keys, 'action', 'jaydocsFollowLink', {}, { context: 'normal' })
  // Normal 의 `Tab` 은 Vim 처럼 `Ctrl-i`(점프 목록 앞으로) — 이 매핑이 없으면 편집기의 들여쓰기가 돌아 Normal 에서 글이 바뀌었다
  m.Vim.mapCommand('<Tab>', 'action', 'jumpListWalk', { forward: true }, { context: 'normal' })

  // 패키지의 `<C-o>` · `<C-i>` 동작을 갈아 끼운다 (키 맵은 그대로)
  m.Vim.defineAction('jumpListWalk', (cm, args, vim) => {
    if (vim.visualMode) return
    const a = args as { forward?: boolean; repeat?: number }
    const path = mdViewPathOf((cm as unknown as { cm6: EditorView }).cm6)
    const pos = lists.of(cm).walk((a.forward ? 1 : -1) * (a.repeat || 1), linkArrival(path))
    if (pos) cm.setCursor(pos as never)
    else runCommand(a.forward ? 'navForward' : 'navBack')
  })
}
