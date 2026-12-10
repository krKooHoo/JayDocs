import { backend } from '../backend'

/**
 * 그림 상태 (DESIGN §65) — 편집기 커서 줄의 그림 링크와 그 파일이 있는지(I9), 그림 파일이 생겼다는 알림.
 * 팔레트 · 맥락 메뉴의 "이 그림을 예전 경로에서 가져오기" 가 켜질지(`enabled`)는 동기로 정해야 해서,
 * 커서가 그림 링크 줄로 갈 때 파일을 미리 확인해 둔다(`docAssets.ts` 의 `imageCursorWatch`). 의존이 없는 작은 모듈 — paneCommands 가 읽는다.
 */
export interface CursorImage {
  /** 문서의 앱 경로 */
  doc: string
  /** 그림의 앱 경로 */
  path: string
  /** 링크에 적힌 상대 경로 (문서 폴더 기준, 풀어 쓴 것) */
  rel: string
  /** 파일이 없다 · 있다 · 아직 모름 */
  missing: boolean | null
}

let current: CursorImage | null = null

export function cursorImage(): CursorImage | null {
  return current
}

/** 커서 줄의 그림이 바뀌었을 때. 같은 그림이면 다시 확인하지 않는다 */
export function setCursorImage(next: Omit<CursorImage, 'missing'> | null) {
  if (!next) { current = null; return }
  if (current && current.doc === next.doc && current.path === next.path) return
  const mine: CursorImage = { ...next, missing: null }
  current = mine
  recheck(mine)
}

function recheck(c: CursorImage) {
  c.missing = null
  backend().stat(c.path).then(() => false, () => true).then((missing) => { if (current === c) c.missing = missing })
}

/** 가져온 뒤 · 지운 뒤 다시 확인하지 않고 알려 둔다 */
export function markCursorImage(path: string, missing: boolean) {
  if (current?.path === path) current.missing = missing
}

/** 가져오기 명령을 켤까: 커서 줄에 문서 폴더 아래를 가리키는 그림 링크가 있고, 그 파일이 없다(확인 중이면 켜 두고 실행 때 다시 본다) */
export function canImportCursorImage(): boolean {
  return !!current && current.missing !== false
}

// ---- 그림 파일이 생겼다는 알림 — 미리보기의 깨진 그림(LocalImage)이 다시 불러온다.
// 문서를 옮기면 미리보기가 새 경로로 먼저 그려지고 그림은 그 뒤에 옮겨진다. 가져오기는 문서 글이 바뀌지 않아 미리보기가 다시 그려지지 않는다
const listeners = new Set<() => void>()

export function imagesChanged() {
  if (current) recheck(current) // 커서 줄의 그림이 생겼을 수 있다
  for (const l of listeners) l()
}

export function onImagesChanged(fn: () => void): () => void {
  listeners.add(fn)
  return () => { listeners.delete(fn) }
}
