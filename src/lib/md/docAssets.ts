import { markdownLanguage } from '@codemirror/lang-markdown'
import { syntaxTree } from '@codemirror/language'
import type { EditorState, Extension } from '@codemirror/state'
import { ViewPlugin, type EditorView, type ViewUpdate } from '@codemirror/view'
import type { SyntaxNodeRef } from '@lezer/common'
import { backend } from '../backend'
import { askText } from '../dialogs'
import { fileTypeOf } from '../filetypes.mjs'
import { notify, notifyError } from '../notices'
import { splitRootPath } from '../roots.mjs'
import { cursorImage, imagesChanged, markCursorImage, setCursorImage } from './imageState'

/**
 * 문서의 그림을 문서와 함께 (DESIGN §65 I8 · I9).
 *
 * - 문서를 다른 폴더로 옮기면(`F2`) 본문의 **상대 경로 그림**(`![](assets/a.png)` — 문서 폴더 아래)을 같은 상대 위치로 옮긴다.
 *   링크는 그대로라 문서 바이트는 바뀌지 않는다(원칙 7). FSA 는 폴더를 넘는 move 가 없어 복사 후 원본을 지운다(`transfer`).
 *   **같은 폴더의 다른 `.md` 도 쓰는 그림은 복사만 한다**(원본을 두어 그 문서가 깨지지 않게). 위 폴더의 문서가 `하위/assets/…` 로 가리키는 것은 보지 않는다.
 * - 앱이 한 이름 바꾸기 · 옮기기를 작업 공간마다 적어 두고(`jaydocs.renames:<id>`), 찾지 못한 그림을 예전 경로에서 가져온다.
 */

const KEY = 'docAssets'

// ---------------------------------------------------------------- 경로

export const dirOf = (p: string) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '')
export const baseOf = (p: string) => p.slice(p.lastIndexOf('/') + 1)
export const joinPath = (dir: string, rel: string) => (dir ? `${dir}/${rel}` : rel)

/**
 * 링크 주소 → 문서 폴더 기준 상대 경로 (`%XX` · `<…>` 를 풀고 `./` · `a/../` 를 접는다).
 * 바깥 주소 · `data:` · `/` 로 시작하는 주소 · 문서 폴더 위(`../`)를 가리키는 것은 null
 */
export function relUnderDoc(rawHref: string): string | null {
  let href = rawHref.trim().replace(/^<(.*)>$/, '$1').split('#')[0].split('?')[0]
  if (!href || href.startsWith('/') || href.startsWith('\\') || /^[a-z][a-z0-9+.-]*:/i.test(href)) return null
  try { href = decodeURIComponent(href) } catch { /* 잘못된 % 는 그대로 */ }
  const out: string[] = []
  for (const seg of href.replace(/\\/g, '/').split('/')) {
    if (seg === '' || seg === '.') continue
    if (seg === '..') { if (!out.length) return null; out.pop() } else out.push(seg)
  }
  return out.length ? out.join('/') : null
}

export interface ImageLink {
  /** 본문에 적힌 주소 */
  href: string
  /** 문서 폴더 기준 상대 경로 */
  rel: string
  /** 그림의 앱 경로 */
  path: string
}

function linkOf(href: string, docPath: string): ImageLink | null {
  const rel = relUnderDoc(href)
  return rel ? { href, rel, path: joinPath(dirOf(docPath), rel) } : null
}

/** 구문 트리의 `Image` 노드 → 주소 (참조식 `![a][r]` 은 주소가 없다) */
function imageHref(n: SyntaxNodeRef, slice: (from: number, to: number) => string): string | null {
  const url = n.node.getChild('URL')
  return url ? slice(url.from, url.to) : null
}

/**
 * 본문의 `![…](상대 경로)` 중 문서 폴더 아래를 가리키는 것 (같은 그림은 한 번). 코드 블록 안 · `<img>` · 바깥 주소 · 절대 경로는 빼고.
 * 편집기와 같은 파서(GFM)로 읽는다
 */
export function imageLinksOf(text: string, docPath: string): ImageLink[] {
  const out: ImageLink[] = []
  const seen = new Set<string>()
  const slice = (a: number, b: number) => text.slice(a, b)
  markdownLanguage.parser.parse(text).iterate({
    enter: (n) => {
      if (n.name !== 'Image') return
      const href = imageHref(n, slice)
      const link = href === null ? null : linkOf(href, docPath)
      if (link && !seen.has(link.rel.toLowerCase())) { seen.add(link.rel.toLowerCase()); out.push(link) }
      return false
    },
  })
  return out
}

/** 편집기 커서 줄의 그림 링크 — 커서가 든 것, 없으면 그 줄의 첫 것 */
export function imageAtCursor(state: EditorState, docPath: string): ImageLink | null {
  const pos = state.selection.main.head
  const line = state.doc.lineAt(pos)
  let best: ImageLink | null = null
  const slice = (a: number, b: number) => state.sliceDoc(a, b)
  syntaxTree(state).iterate({
    from: line.from,
    to: line.to,
    enter: (n) => {
      if (n.name !== 'Image') return
      const href = imageHref(n, slice)
      const link = href === null ? null : linkOf(href, docPath)
      if (link && (!best || (n.from <= pos && pos <= n.to))) best = link
      return false
    },
  })
  return best
}

/** 커서가 그림 링크 줄로 가면 그 파일이 있는지 미리 본다 — 가져오기 명령의 `enabled` (lib/md/imageState.ts) */
export function imageCursorWatch(docPath: string): Extension {
  const clear = () => { if (cursorImage()?.doc === docPath) setCursorImage(null) }
  const check = (view: EditorView) => {
    // 포커스가 트리 · 그리드 · 다른 창으로 가면 지운다 — 팔레트의 "예전 경로에서 가져오기" 가 지난 편집기의 커서 줄로 켜져 있지 않게
    if (!view.hasFocus) { clear(); return }
    const img = imageAtCursor(view.state, docPath)
    setCursorImage(img && { doc: docPath, path: img.path, rel: img.rel })
  }
  return ViewPlugin.define(() => ({
    update(u: ViewUpdate) { if (u.selectionSet || u.docChanged || u.focusChanged) check(u.view) },
    destroy: clear,
  }))
}

// ---------------------------------------------------------------- 옮기기

async function exists(path: string) {
  try {
    await backend().stat(path)
    return true
  } catch {
    return false
  }
}

/**
 * 그림 하나를 옮긴다 — 새 자리에 바이트 그대로 복사(`Backend.copy`, §63 과 같은 함수)하고 원본을 지운다(Jay, 2026-12-10).
 * 그림 옮기기는 모두 이 함수를 거친다. 원본을 지우지 못하면(읽기 전용으로 가져온 폴더) 복사본은 두고 그 이유를 돌려준다
 */
export async function transfer(from: string, to: string): Promise<{ removed: true } | { removed: false; reason: string }> {
  await backend().copy(from, to)
  try {
    await backend().remove(from)
    return { removed: true }
  } catch (e) {
    return { removed: false, reason: (e as Error).message }
  }
}

export interface MoveResult {
  /** 옮긴 그림 (상대 경로) */
  moved: string[]
  /** 같은 폴더의 다른 문서도 쓰는 그림 — 복사만 하고 원본은 두었다 */
  copied: string[]
  /** 새 자리에 같은 이름이 있어 둔 그림 */
  kept: string[]
  /** 옮기지 못한 그림 — `상대 경로 — 이유` */
  failed: string[]
}

/** 폴더 `dir` 의 `.md` 파일(앱 경로) — 트리에서. `except` 는 뺀다. 트리가 잘렸으면(큰 가져온 폴더) 빠질 수 있다 */
async function siblingDocs(dir: string, except: string): Promise<string[]> {
  const t = await backend().tree()
  const { alias, rel } = splitRootPath(dir)
  let entries = alias === null ? t.entries : t.mounts.find((m) => m.alias === alias)?.entries ?? []
  for (const seg of rel ? rel.split('/') : []) {
    const d = entries.find((e) => e.type === 'dir' && e.name.toLowerCase() === seg.toLowerCase())
    if (!d) return []
    entries = d.children ?? []
  }
  const skip = except.toLowerCase()
  return entries.filter((e) => e.type === 'file' && fileTypeOf(e.path)?.kind === 'md' && e.path.toLowerCase() !== skip).map((e) => e.path)
}

/** 같은 폴더의 다른 문서들이 가리키는 그림의 앱 경로(소문자) — 그 그림은 옮기지 않고 복사만 한다 */
async function sharedImages(docPath: string): Promise<Set<string>> {
  const out = new Set<string>()
  for (const sib of await siblingDocs(dirOf(docPath), docPath)) {
    try {
      for (const l of imageLinksOf((await backend().read(sib)).text, sib)) out.add(l.path.toLowerCase())
    } catch { /* 읽을 수 없는 문서는 건너뛴다 */ }
  }
  return out
}

/**
 * 문서가 `from` 에서 `to` 로 옮겨진 뒤(이름 바꾸기는 이미 끝났다) 그 문서의 상대 경로 그림을 같은 상대 위치로 옮긴다.
 * 같은 폴더 안에서 이름만 바뀌었으면 할 일이 없다. 본문은 저장된 것을 읽는다(이름 바꾸기 전에 저장을 요구한다).
 * 원본 자리에 없는 그림은 건너뛴다(이미 깨진 링크). 같은 폴더의 다른 `.md` 도 쓰는 그림은 복사만 한다(`copied`)
 */
export async function moveDocAssets(from: string, to: string): Promise<MoveResult> {
  const r: MoveResult = { moved: [], copied: [], kept: [], failed: [] }
  if (dirOf(from).toLowerCase() === dirOf(to).toLowerCase() || fileTypeOf(to)?.kind !== 'md') return r
  let text: string
  try {
    text = (await backend().read(to)).text
  } catch {
    return r
  }
  const links = imageLinksOf(text, from)
  const shared = links.length ? await sharedImages(from) : new Set<string>()
  for (const link of links) {
    const dst = joinPath(dirOf(to), link.rel)
    if (!(await exists(link.path))) continue
    if (await exists(dst)) { r.kept.push(link.rel); continue }
    try {
      if (shared.has(link.path.toLowerCase())) {
        await backend().copy(link.path, dst)
        r.copied.push(link.rel)
        continue
      }
      const t = await transfer(link.path, dst)
      if (t.removed) r.moved.push(link.rel)
      else r.failed.push(`${link.rel} — 복사했지만 원본을 지우지 못했습니다: ${t.reason}`)
    } catch (e) {
      r.failed.push(`${link.rel} — ${(e as Error).message}`)
    }
  }
  await removeEmptied(dirOf(from), r.moved)
  return r
}

/**
 * 옮긴 그림이 있던 폴더(`assets/` 와 그 안)가 비었으면 지운다 — 트리에 빈 `assets` 가 남지 않게. 안쪽부터, 문서 폴더는 두고.
 * 지우기는 비어 있을 때만 된다(재귀 없이 — 남은 파일이 있으면 그 폴더는 그대로)
 */
async function removeEmptied(docDir: string, rels: string[]) {
  const dirs = new Set<string>()
  for (const rel of rels) for (let d = dirOf(rel); d; d = dirOf(d)) dirs.add(d)
  for (const d of [...dirs].sort((a, b) => b.split('/').length - a.split('/').length)) {
    try { await backend().remove(joinPath(docDir, d)) } catch { /* 비어 있지 않다 */ }
  }
}

// ---------------------------------------------------------------- 이름 바꾸기 기록

/** [예전 경로, 새 경로] — 오래된 것부터 */
export type RenameLog = [string, string][]
export const RENAME_MAX = 200
const RENAME_KEY = 'jaydocs.renames:'

export function addRename(log: RenameLog, from: string, to: string): RenameLog {
  return [...log, [from, to] as [string, string]].slice(-RENAME_MAX)
}

/** 이 경로가 예전에 있던 경로들 — 최근 것부터, 여러 번 옮겼으면 거슬러 올라간다 */
export function previousPaths(log: RenameLog, path: string): string[] {
  const known = new Set([path.toLowerCase()])
  const out: string[] = []
  for (let i = log.length - 1; i >= 0; i--) {
    const [from, to] = log[i]
    if (!known.has(to.toLowerCase()) || known.has(from.toLowerCase())) continue
    known.add(from.toLowerCase())
    out.push(from)
  }
  return out
}

async function logKey() {
  return RENAME_KEY + (await backend().info()).id
}

function readLog(key: string): RenameLog {
  try {
    const v = JSON.parse(localStorage.getItem(key) ?? '[]') as unknown
    return Array.isArray(v) ? v.filter((x): x is [string, string] => Array.isArray(x) && typeof x[0] === 'string' && typeof x[1] === 'string') : []
  } catch {
    return []
  }
}

/** 앱에서 한 이름 바꾸기 · 옮기기를 적는다 (이 브라우저, 작업 공간마다 200개까지) */
export async function noteRename(from: string, to: string) {
  const key = await logKey()
  try { localStorage.setItem(key, JSON.stringify(addRename(readLog(key), from, to))) } catch { /* 저장소가 막혔으면 기록 없이 */ }
}

export async function previousPathsOf(path: string): Promise<string[]> {
  return previousPaths(readLog(await logKey()), path)
}

/** App 의 이름 바꾸기 뒤에 한 줄로 — 기록하고, 폴더가 바뀌었으면 그림을 함께 옮기고 알린다 */
export async function docMoved(from: string, to: string) {
  await noteRename(from, to)
  const r = await moveDocAssets(from, to)
  if (r.moved.length || r.copied.length || r.failed.length) imagesChanged()
  if (r.moved.length) notify(`그림 ${r.moved.length}개를 함께 옮김`, { key: KEY, items: r.moved })
  if (r.copied.length) notify(`같은 폴더의 다른 문서도 쓰는 그림 ${r.copied.length}개는 복사만 했습니다 — 원본은 그대로`, { key: `${KEY}:copied`, items: r.copied })
  if (r.kept.length) notify(`새 자리에 같은 이름의 그림이 있어 ${r.kept.length}개는 옮기지 않았습니다 — 링크는 새 자리의 그림을 가리킵니다`, { key: `${KEY}:kept`, items: r.kept })
  if (r.failed.length) notifyError(`그림 ${r.failed.length}개를 함께 옮기지 못했습니다`, { key: `${KEY}:failed`, items: r.failed })
}

// ---------------------------------------------------------------- 예전 경로에서 가져오기

export interface MissingImageCandidates {
  paths: string[]
  /** ① 이 문서의 예전 경로에서 찾았다(내 그림 — 옮긴다). false 면 ② 다른 문서의 `assets/` 일 수 있어 복사만 한다 */
  mine: boolean
}

/**
 * 찾지 못한 그림(`docPath` 에서 `rel`)의 후보: ① 이 문서의 예전 경로들에서 같은 상대 링크를 푼 자리 ② 없으면 연 폴더 전체의
 * `assets/` 폴더에서 같은 파일 이름
 */
export async function findMissingImage(docPath: string, rel: string): Promise<MissingImageCandidates> {
  const target = joinPath(dirOf(docPath), rel).toLowerCase()
  const fromOld: string[] = []
  for (const old of await previousPathsOf(docPath)) {
    const p = joinPath(dirOf(old), rel)
    if (p.toLowerCase() !== target && !fromOld.some((x) => x.toLowerCase() === p.toLowerCase()) && (await exists(p))) fromOld.push(p)
  }
  if (fromOld.length) return { paths: fromOld, mine: true }
  const name = baseOf(rel)
  return { paths: (await backend().findFiles(name)).filter((p) => p.toLowerCase() !== target && baseOf(dirOf(p)).toLowerCase() === 'assets'), mine: false }
}

/** 후보가 여럿이면 번호로 고른다 (DESIGN §65 I9 — 새 목록 창보다 작은 쪽) */
async function pickCandidate(rel: string, list: string[]): Promise<string | null> {
  const picked: { path: string | null } = { path: null }
  await askText({
    title: `예전 경로에서 가져오기 — ${baseOf(rel)}`,
    label: '번호',
    hint: list.map((p, i) => `${i + 1}) ${p}`).join('   '),
    value: '1',
    okLabel: '가져오기',
    submit: (v) => {
      const n = Number(v.trim())
      if (!Number.isInteger(n) || n < 1 || n > list.length) return `1 ~ ${list.length} 사이의 번호를 넣으세요`
      picked.path = list[n - 1]
      return null
    },
  })
  return picked.path
}

/** 팔레트 · 맥락 메뉴의 "이 그림을 예전 경로에서 가져오기" */
export async function importOldImage(docPath: string, rel: string) {
  const target = joinPath(dirOf(docPath), rel)
  if (await exists(target)) { markCursorImage(target, false); notify(`그림이 이미 있습니다: ${target}`, { key: KEY }); return }
  let found: MissingImageCandidates
  try {
    found = await findMissingImage(docPath, rel)
  } catch (e) {
    notifyError(`찾지 못했습니다: ${(e as Error).message}`, { key: KEY })
    return
  }
  const list = found.paths
  if (!list.length) { notify(`예전 경로에서도, 연 폴더의 assets/ 에서도 ${baseOf(rel)} 를 찾지 못했습니다`, { key: KEY }); return }
  const from = list.length === 1 ? list[0] : await pickCandidate(rel, list)
  if (!from) return
  try {
    // ② 로 찾은 그림은 다른 문서의 것일 수 있다 — 복사만 (그 문서가 깨지지 않게). ① 은 내 그림이니 옮긴다
    const t = found.mine ? await transfer(from, target) : (await backend().copy(from, target), { removed: false as const, reason: null })
    markCursorImage(target, false)
    imagesChanged()
    if (t.removed) notify(`가져옴: ${from} → ${target}`, { key: KEY })
    else if (t.reason === null) notify(`가져옴(복사): ${from} → ${target} — 다른 문서의 그림일 수 있어 원본은 두었습니다`, { key: KEY })
    else notify(`가져옴(복사): ${from} → ${target} — 원본은 지우지 못했습니다: ${t.reason}`, { key: KEY })
  } catch (e) {
    notifyError(`가져오지 못했습니다: ${(e as Error).message}`, { key: KEY })
  }
}
