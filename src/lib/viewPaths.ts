import type { EditorView } from '@codemirror/view'

/** 편집기 → 그 문서의 앱 경로 (링크 · tsv-view 의 상대 경로 기준, Vim 점프 목록 §72). MarkdownPane 이 편집기를 만들 때 넣는다 */
const viewPaths = new WeakMap<EditorView, string>()

export function setMdViewPath(view: EditorView, path: string) {
  viewPaths.set(view, path)
}

export function mdViewPathOf(view: EditorView): string | undefined {
  return viewPaths.get(view)
}
