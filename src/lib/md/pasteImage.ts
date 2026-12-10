import { syntaxTree } from '@codemirror/language'
import type { EditorState, Extension } from '@codemirror/state'
import { EditorView, ViewPlugin } from '@codemirror/view'
import { backend } from '../backend'
import { splitRootPath } from '../roots.mjs'
import { notify, notifyError } from '../notices'
import { fileTypeOf } from '../filetypes.mjs'
import { dirOf, imageAtCursor, imageCursorWatch, importOldImage, joinPath } from './docAssets'
import { imagesChanged } from './imageState'

/**
 * `.md` 편집기에 그림 붙여넣기 · 그림 URL (DESIGN §65 I1~I7).
 *
 * - 클립보드에 그림(`image/*`)만 있으면 문서와 같은 폴더의 `assets/` 에 `<문서 이름>-<yyyyMMdd-HHmmss>.<확장자>` 로 저장하고
 *   커서에 `![](assets/…)` 를 넣는다. 여러 장이면 줄마다. 같은 이름이 있으면 `-2`, `-3` …
 * - 글이 함께 있으면 글을 붙인다 — Excel · Word 는 복사한 칸 · 글의 그림을 같이 넣는다(그때 그림을 저장하면 안 된다).
 * - 붙이는 글이 그림 URL 하나(`.png .jpg .jpeg .gif .webp .svg` 로 끝나는 http(s))면 `![](url)`. 그 밖의 글 · URL 은 그대로.
 *   링크 · 그림의 괄호 안(`[글](|` 포함) · 인라인 코드 · 코드 블록 · HTML 블록 안에서는 바꾸지 않는다 — 주소 그대로가 맞는 자리다.
 * - 그림 저장이 끝난 뒤 링크는 **붙여넣기 때의 자리**(그 뒤 편집으로 밀린 만큼 옮겨서)에 들어간다 — 저장 중에 고른 글을 덮어쓰지 않는다.
 * - 읽기 전용 · 파일 하나만 가져온 곳은 알리고 붙이지 않는다. 하이브리드 표 칸(textarea)은 제 붙여넣기를 쓴다.
 */

const KEY = 'pasteImage'
const isMarkdownPath = (p: string) => fileTypeOf(p)?.kind === 'md'
export const ASSETS_DIR = 'assets'

/** 클립보드 형식 → 확장자. 이것 말고는 저장하지 않는다 */
export const IMAGE_EXT: Readonly<Record<string, string>> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp' }

const pad = (n: number) => String(n).padStart(2, '0')

/** 이 컴퓨터 시각으로 `yyyyMMdd-HHmmss` */
export function timeStamp(d: Date): string {
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`
}

/** 문서 이름(확장자 뗀 것) */
export function docStem(docPath: string): string {
  const name = docPath.slice(docPath.lastIndexOf('/') + 1)
  const dot = name.lastIndexOf('.')
  return dot > 0 ? name.slice(0, dot) : name
}

/** n 번째 후보 이름 — 1 은 그대로, 2 부터 `-2` */
export function imageFileName(stem: string, stamp: string, ext: string, n = 1): string {
  return `${stem}-${stamp}${n > 1 ? `-${n}` : ''}.${ext}`
}

/** 겹치지 않는 첫 이름. taken: 그 이름이 이미 있는가 */
export async function freeImageName(stem: string, stamp: string, ext: string, taken: (name: string) => boolean | Promise<boolean>): Promise<string> {
  for (let n = 1; ; n++) {
    const name = imageFileName(stem, stamp, ext, n)
    if (!(await taken(name))) return name
  }
}

/** 링크에 넣는 주소 — 빈칸 · 괄호가 있으면 `<…>` 로 감싼다 (CommonMark) */
export function imageMarkdown(href: string): string {
  return /[\s()]/.test(href) ? `![](<${href}>)` : `![](${href})`
}

/** 이 안에서는 그림 URL 을 `![](…)` 로 바꾸지 않는다 — 주소가 그대로 들어가야 하는 자리 */
const RAW_URL_NODES = new Set(['Link', 'Image', 'URL', 'LinkTitle', 'InlineCode', 'FencedCode', 'CodeBlock', 'CodeText', 'HTMLBlock', 'HTMLTag', 'Autolink'])

/**
 * 커서 자리가 그림 URL 을 그대로 두어야 하는 곳인가 — 링크 · 그림 · 코드 안, 또는 바로 앞이 `](` · `](<` (아직 닫히지 않은 링크의 주소 자리,
 * 파서는 `)` 가 올 때까지 Link 로 보지 않는다). 그림 URL 붙여넣기(I6)가 `[글](![](url)` 을 만들지 않게
 */
export function urlStaysRaw(state: EditorState): boolean {
  const { from, to } = state.selection.main
  const before = state.doc.sliceString(state.doc.lineAt(from).from, from)
  if (/\]\(\s*<?\s*$/.test(before)) return true
  for (let n = syntaxTree(state).resolveInner(from, -1); n; n = n.parent!) if (RAW_URL_NODES.has(n.name)) return true
  if (to !== from) for (let n = syntaxTree(state).resolveInner(to, 1); n; n = n.parent!) if (RAW_URL_NODES.has(n.name)) return true
  return false
}

/** 붙이는 글이 그림 URL 하나면 그 URL. 앞뒤 빈칸은 무시하고, 안에 빈칸 · 줄바꿈이 있으면 아니다 */
export function imageUrlOf(text: string): string | null {
  const t = text.trim()
  return /^https?:\/\/[^\s]+\.(?:png|jpe?g|gif|webp|svg)$/i.test(t) ? t : null
}

/** 저장할 수 없는 곳이면 그 이유 */
function targetProblem(view: EditorView, docPath: string): string | null {
  if (view.state.readOnly) return '읽기 전용이라 그림을 저장할 수 없습니다'
  const { alias } = splitRootPath(docPath)
  try {
    if (alias !== null && backend().rootDetail(alias).file) return '읽기 전용이라 그림을 저장할 수 없습니다 — 파일 하나만 가져온 곳에는 새 파일을 만들 수 없습니다'
  } catch { /* 주 폴더의 `@이름` 폴더 */ }
  return null
}

async function exists(path: string) {
  try {
    await backend().stat(path)
    return true
  } catch {
    return false
  }
}

/**
 * 저장이 끝나기를 기다리는 동안 붙여넣은 자리(선택 범위)를 편집에 맞춰 옮겨 둔다 — 링크는 그 자리에 들어간다.
 * `pasteImageExtension` 의 `spotTracker` 가 문서가 바뀔 때마다 옮긴다. 확장이 없는 편집기(시험)는 처음 자리 그대로
 */
interface Spot { from: number; to: number }
const pendingSpots = new WeakMap<EditorView, Set<Spot>>()
const spotTracker = ViewPlugin.define(() => ({
  update(u) {
    if (!u.docChanged) return
    const spots = pendingSpots.get(u.view)
    if (!spots) return
    for (const s of spots) {
      s.from = u.changes.mapPos(s.from, 1)
      s.to = Math.max(s.from, u.changes.mapPos(s.to, 1))
    }
  },
}))

/** 그림들을 `assets/` 에 저장하고 붙여넣은 자리에 링크를 넣는다 */
export async function saveImages(view: EditorView, docPath: string, files: readonly Blob[]) {
  const why = targetProblem(view, docPath)
  if (why) { notify(why, { key: KEY }); return }
  const spot: Spot = { from: view.state.selection.main.from, to: view.state.selection.main.to }
  let spots = pendingSpots.get(view)
  if (!spots) pendingSpots.set(view, (spots = new Set()))
  spots.add(spot)
  try {
    await saveImagesAt(view, docPath, files, spot)
  } finally {
    spots.delete(spot)
  }
}

async function saveImagesAt(view: EditorView, docPath: string, files: readonly Blob[], spot: Spot) {
  const stem = docStem(docPath)
  const stamp = timeStamp(new Date())
  const dir = joinPath(dirOf(docPath), ASSETS_DIR)
  const links: string[] = []
  const saved: string[] = []
  for (const f of files) {
    const ext = IMAGE_EXT[f.type]
    if (!ext) { notify(`붙일 수 없는 그림 형식입니다 (${f.type || '알 수 없음'}) — PNG · JPG · GIF · WebP 만 저장합니다`, { key: KEY }); continue }
    try {
      const name = await freeImageName(stem, stamp, ext, (n) => exists(joinPath(dir, n)))
      await backend().writeBinary(joinPath(dir, name), new Uint8Array(await f.arrayBuffer()))
      links.push(imageMarkdown(`${ASSETS_DIR}/${name}`))
      saved.push(joinPath(dir, name))
    } catch (e) {
      notifyError(`그림을 저장하지 못했습니다: ${(e as Error).message}`, { key: KEY })
      return
    }
  }
  if (!links.length) return
  imagesChanged()
  if (!view.dom.isConnected || view.state.readOnly) { notify(`그림을 저장했지만 편집기가 닫혀 링크를 넣지 못했습니다`, { key: KEY, items: saved }); return }
  const insert = links.join('\n')
  const len = view.state.doc.length
  const from = Math.min(spot.from, len)
  const to = Math.min(Math.max(spot.to, from), len)
  view.dispatch({ changes: { from, to, insert }, selection: { anchor: from + insert.length }, userEvent: 'input.paste', scrollIntoView: true })
  notify(saved.length === 1 ? `그림을 저장함: ${saved[0]}` : `그림 ${saved.length}개를 저장함`, { key: KEY, items: saved.length > 1 ? saved : undefined })
}

/** 클립보드의 그림 파일. 글(text/plain)이 함께 있으면 없는 것으로 본다 */
export function clipboardImages(dt: DataTransfer): File[] {
  if (dt.getData('text/plain').trim()) return []
  const files = [...dt.files].filter((f) => f.type.startsWith('image/'))
  if (files.length) return files
  return [...dt.items].filter((it) => it.kind === 'file' && it.type.startsWith('image/')).map((it) => it.getAsFile()).filter((f): f is File => !!f)
}

function onPaste(e: ClipboardEvent, view: EditorView, docPath: string): boolean {
  const t = e.target
  // 하이브리드 표 칸 · 위젯 안의 입력 칸은 제 붙여넣기를 쓴다
  if (t instanceof Element && t.closest('textarea, input, .cm-hybrid-block')) return false
  const dt = e.clipboardData
  if (!dt) return false
  const files = clipboardImages(dt)
  if (files.length) {
    e.preventDefault()
    void saveImages(view, docPath, files)
    return true
  }
  const url = imageUrlOf(dt.getData('text/plain'))
  if (!url || view.state.readOnly || urlStaysRaw(view.state)) return false
  e.preventDefault()
  view.dispatch(view.state.replaceSelection(imageMarkdown(url)), { userEvent: 'input.paste', scrollIntoView: true })
  return true
}

/** 팔레트 "편집기: 클립보드의 그림 붙여넣기" — `navigator.clipboard.read()` 로 같은 일. 권한이 막히면 알린다 */
export async function pasteClipboardImage(view: EditorView, docPath: string) {
  const why = targetProblem(view, docPath)
  if (why) { notify(why, { key: KEY }); return }
  let items: ClipboardItems
  try {
    items = await navigator.clipboard.read()
  } catch (e) {
    notify(`클립보드를 읽을 수 없습니다 (${(e as Error).name || '권한 없음'}) — 브라우저가 막았습니다. 편집기에서 Ctrl+V 로 붙여 넣으세요`, { key: KEY })
    return
  }
  const blobs: Blob[] = []
  for (const it of items) {
    const type = it.types.find((ty) => ty.startsWith('image/'))
    if (type) blobs.push(await it.getType(type))
  }
  if (!blobs.length) { notify('클립보드에 그림이 없습니다', { key: KEY }); return }
  await saveImages(view, docPath, blobs)
  view.focus()
}

/** 마크다운 창이 받은 팔레트 명령 `editorPasteImage` · `editorImageFromOld` (MarkdownPane 의 한 줄) */
export function runImageCommand(id: 'editorPasteImage' | 'editorImageFromOld', view: EditorView | null, docPath: string, previewOnly: boolean) {
  if (!view) return
  if (!isMarkdownPath(docPath)) { notify('그림은 마크다운(.md) 문서에서만 붙입니다', { key: KEY }); return }
  if (previewOnly) { notify('미리보기 전용 모드에서는 할 수 없습니다 — 보기 모드 순환은 Ctrl+Shift+V', { key: KEY }); return }
  if (id === 'editorPasteImage') { void pasteClipboardImage(view, docPath); return }
  const img = imageAtCursor(view.state, docPath)
  if (!img) { notify('커서 줄에 문서 폴더 아래를 가리키는 그림 링크 ![](…) 가 없습니다', { key: KEY }); return }
  void importOldImage(docPath, img.rel).then(() => { if (view.dom.isConnected) view.focus() })
}

/** `.md` 편집기에 붙는 확장 — cm.ts 의 baseExtensions 가 한 줄로 넣는다 */
export function pasteImageExtension(docPath: string): Extension {
  return [EditorView.domEventHandlers({ paste: (e, view) => onPaste(e, view, docPath) }), spotTracker, imageCursorWatch(docPath)]
}
