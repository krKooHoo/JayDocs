import { syntaxTree } from '@codemirror/language'
import type { EditorState } from '@codemirror/state'
import type { SyntaxNode } from '@lezer/common'
import { isDocName } from '../filetypes.mjs'
import { resolveViewPath } from './tsvView'

/**
 * 마크다운 링크의 종류 (DESIGN §72) — 편집기의 커서 · 미리보기 · 하이브리드 표의 링크가 같은 판단을 쓴다.
 * 실제로 여는 것은 `followLink.ts`. 여기는 화면(DOM)에 손대지 않는 것만 — 테스트가 node 에서 돈다.
 */
export type LinkTarget =
  /** 다른 문서. `anchor` 가 있으면 그 제목으로 */
  | { kind: 'doc'; path: string; anchor?: string }
  /** 같은 문서의 `#제목`. `path` 는 링크가 든 문서 */
  | { kind: 'anchor'; path: string; anchor: string }
  /** `http(s)://` — 새 브라우저 탭 */
  | { kind: 'web'; url: string }

function decode(s: string): string {
  try { return decodeURIComponent(s) } catch { return s /* 잘못된 % 는 그대로 */ }
}

/** 마크다운 링크는 그 md 파일 위치 기준. `/` 로 시작하면 그 md 가 속한 루트(주 폴더 또는 가져온 폴더) 기준 */
export function resolveLink(rawHref: string, mdPath: string): string {
  // react-markdown 이 한글 등을 %XX 로 바꿔 넘긴다 → 파일 경로로 되돌린다
  const href = decode(rawHref)
  if (href.startsWith('/')) return resolveViewPath(href, mdPath)
  return resolveViewPath(href.startsWith('./') || href.startsWith('../') ? href : './' + href, mdPath)
}

/** 링크 주소(`[글](주소)` · `<a href>`) → 따라갈 곳. 앱도 브라우저 탭도 열 것이 아니면(메일 주소 · 문서가 아닌 파일) null */
export function classifyLink(rawHref: string, mdPath: string): LinkTarget | null {
  const href = rawHref.trim().replace(/^<(.*)>$/, '$1')
  if (!href) return null
  if (/^https?:\/\//i.test(href)) return { kind: 'web', url: href }
  if (href.startsWith('//') || /^[a-z][a-z0-9+.-]*:/i.test(href)) return null
  const hash = href.indexOf('#')
  const file = hash < 0 ? href : href.slice(0, hash)
  const anchor = hash < 0 ? '' : decode(href.slice(hash + 1))
  if (!file) return anchor ? { kind: 'anchor', path: mdPath, anchor } : null
  const path = resolveLink(file, mdPath)
  if (!isDocName(path)) return null
  if (!anchor) return { kind: 'doc', path }
  return path === mdPath ? { kind: 'anchor', path, anchor } : { kind: 'doc', path, anchor }
}

/** 글 속의 맨 주소 · `<주소>` (GFM 자동 링크). 미리보기처럼 `www.` 는 `http://` 를 붙인다 */
export function classifyBareUrl(text: string): LinkTarget | null {
  const t = text.trim()
  if (/^https?:\/\//i.test(t)) return { kind: 'web', url: t }
  if (/^www\./i.test(t)) return { kind: 'web', url: `http://${t}` }
  return null
}

/** 편집기 커서 자리의 링크 — `[글](주소)` 의 글 · 주소 어디서든, `<주소>` · 맨 주소. 없으면 null */
export function linkAt(state: EditorState, mdPath: string): LinkTarget | null {
  const pos = state.selection.main.head
  const tree = syntaxTree(state)
  for (const side of [1, -1] as const) {
    for (let n: SyntaxNode | null = tree.resolveInner(pos, side); n; n = n.parent) {
      let link: LinkTarget | null = null
      if (n.name === 'Link') {
        const url = n.getChild('URL')
        if (url) link = classifyLink(state.sliceDoc(url.from, url.to), mdPath)
      } else if (n.name === 'URL' && !['Link', 'Image', 'LinkReference'].includes(n.parent?.name ?? '')) {
        link = classifyBareUrl(state.sliceDoc(n.from, n.to))
      }
      if (link) return link
    }
  }
  return null
}

/** 화면에 보일 링크 이름 — 맥락 메뉴 머리 */
export function linkText(link: LinkTarget): string {
  if (link.kind === 'web') return link.url
  if (link.kind === 'anchor') return `#${link.anchor}`
  return link.anchor ? `${link.path}#${link.anchor}` : link.path
}

// ---------------------------------------------------------------- 제목 앵커

/** GitHub 식 — 소문자, 글자 · 숫자 · `_` · `-` · 공백만 남기고 공백 하나마다 `-`. 한글은 그대로 */
export function slugifyHeading(text: string): string {
  return text.trim().toLowerCase().replace(/[^\p{L}\p{M}\p{N}\p{Pc} -]/gu, '').replace(/ /g, '-')
}

/** 문서의 제목 글들(표식을 뗀 것) → 앵커. 같은 앵커가 또 나오면 `-1` · `-2` */
export function headingSlugs(texts: readonly string[]): string[] {
  const seen = new Map<string, number>()
  return texts.map((text) => {
    const base = slugifyHeading(text)
    let slug = base
    while (seen.has(slug)) {
      const n = seen.get(base)! + 1
      seen.set(base, n)
      slug = `${base}-${n}`
    }
    seen.set(slug, 0)
    return slug
  })
}

/** 그 앵커의 제목 순번. 앵커를 제목 글 그대로 적은 것(`<#설치 방법>`)도 받는다. 없으면 -1 */
export function findHeading(texts: readonly string[], anchor: string): number {
  const slugs = headingSlugs(texts)
  const i = slugs.indexOf(anchor.toLowerCase())
  return i >= 0 ? i : slugs.indexOf(slugifyHeading(anchor))
}

// ---------------------------------------------------------------- 렌더한 <a> 에 싣기 (미리보기 · 하이브리드 표)

/** `data-doc-link`(§40) · `data-doc-anchor` · `data-doc-here`(같은 문서) · `data-web-link` */
export function linkAttrs(link: LinkTarget): Record<string, string> {
  if (link.kind === 'web') return { 'data-web-link': link.url }
  const out: Record<string, string> = { 'data-doc-link': link.path }
  if (link.anchor) out['data-doc-anchor'] = link.anchor
  if (link.kind === 'anchor') out['data-doc-here'] = ''
  return out
}

/** `linkAttrs` 를 단 요소(나 그 안)에서 링크를 되읽는다 */
export function linkFromElement(el: Element): LinkTarget | null {
  const a = el.closest('[data-doc-link], [data-web-link]')
  if (!a) return null
  const url = a.getAttribute('data-web-link')
  if (url !== null) return { kind: 'web', url }
  const path = a.getAttribute('data-doc-link')!
  const anchor = a.getAttribute('data-doc-anchor')
  if (!anchor) return { kind: 'doc', path }
  return a.hasAttribute('data-doc-here') ? { kind: 'anchor', path, anchor } : { kind: 'doc', path, anchor }
}
