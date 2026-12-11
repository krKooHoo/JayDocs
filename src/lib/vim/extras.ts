/**
 * 앱이 Vim 에 더한 것 — 켤 때만 불러온다(원칙 2, DESIGN §62 V2). `vimMode.ts` 의 `loadVim` 이 패키지와 함께 `import()` 해서
 * 따로 청크가 된다. 여기에 정적으로 붙이는 모듈만 이 청크에 든다 — 꺼져 있을 때도 쓰는 것(`jumpList.ts` · 링크 따라가기)은 앱 번들에 남는다.
 */
export { vimIme } from './ime' // 한글 상태의 Normal 키 · `:` 한글 이름 · 조합 중 Esc (DESIGN §68)
export { noticeBrowserTab } from './tabNotice' // 브라우저 탭이면 Ctrl+W 알림 한 번 (DESIGN §68 R5)
export { vimGutter } from './gutter' // 마크 칸 · :set nu/rnu (DESIGN §69)
export { registerWindowKeys } from './windows' // 창 · 탭 · 접기 (DESIGN §70)
export { installVimLinks } from './links' // gf · gd · 점프 목록 끝의 Ctrl+O · Ctrl+I (DESIGN §72)
