import { EditorView } from '@codemirror/view'
import type { Components } from 'react-markdown'
import { followLink, scrollToRenderedHeading, scrollWithin } from '../lib/md/followLink'
import { classifyLink, linkAttrs, type LinkTarget } from '../lib/md/links'

/**
 * 렌더한 마크다운의 `<a>` — 미리보기 · 훑어보기 · 하이브리드 표 칸이 같이 쓴다 (DESIGN §72).
 * 문서 · `#제목` 링크는 앱에서 따라가고, 바깥 주소는 새 브라우저 탭. 종류는 편집기의 커서와 같은 `classifyLink`.
 */

/** 누른 링크 — 창 안이면 그 창의 편집기를 기준으로, 창 밖(훑어보기)의 `#제목` 은 그 글 안에서만 옮긴다 */
function follow(link: LinkTarget, el: Element) {
  const pane = el.closest<HTMLElement>('.pane')
  const editor = el.closest<HTMLElement>('.cm-editor') ?? pane?.querySelector<HTMLElement>('.cm-editor')
  if (link.kind === 'anchor' && !pane) {
    const body = el.closest('.preview-body')
    if (body) scrollToRenderedHeading(body, link.anchor)
    return
  }
  followLink(link, { view: editor ? EditorView.findFromDOM(editor) : null })
}

export function mdLink(mdPath: string): NonNullable<Components['a']> {
  return ({ node: _node, href, children, ...rest }) => {
    // 각주(remark-gfm)의 `#user-content-…` — 제목이 아니라 그 글 안의 자리
    if (href?.startsWith('#user-content-')) {
      return (
        <a href={href} {...rest} onClick={(e) => {
          e.preventDefault()
          const el = e.currentTarget.closest('.preview-body')?.querySelector<HTMLElement>(`[id="${CSS.escape(href.slice(1))}"]`)
          if (el) scrollWithin(el)
        }}>{children}</a>
      )
    }
    const link = href ? classifyLink(href, mdPath) : null
    // data-doc-link 등: 맥락 메뉴 · 팔레트의 "커서의 링크 열기" 가 읽는다 (DESIGN §40)
    if (link && link.kind !== 'web') return <a href={href} {...linkAttrs(link)} {...rest} onClick={(e) => { e.preventDefault(); follow(link, e.currentTarget) }}>{children}</a>
    return <a href={href} target="_blank" rel="noreferrer" {...(link ? linkAttrs(link) : {})} {...rest}>{children}</a>
  }
}
