export interface TreeEntry {
  type: 'dir' | 'file'
  name: string
  path: string
  children?: TreeEntry[]
  /** 가져온 폴더의 루트 노드 (`@별칭`) 일 때만 */
  mount?: MountInfo
}

/** 가져온 폴더 (DESIGN §18). 앱 경로는 `@별칭/…` */
export interface MountInfo {
  alias: string
  /** 폴더 이름. 브라우저는 절대 경로를 알려 주지 않는다 */
  folder: string
  readOnly: boolean
  /** 항목이 너무 많아 트리를 다 훑지 못했다 */
  truncated: boolean
  /** 사용자가 넣은 전체 경로 */
  path: string | null
  /** 파일 하나만 가져왔다 — 그 안에서는 그 파일을 고치는 것만 된다 (DESIGN §28) */
  file?: boolean
}
export interface MountTree extends MountInfo {
  entries: TreeEntry[]
  error: string | null
}
/** 최근에 해제한 폴더 */
export interface RecentMount {
  alias: string
  folder: string
  readOnly: boolean
  path: string | null
  /** 파일 하나를 가져왔던 것 */
  file?: boolean
}
/** 주 폴더(alias null) 또는 가져온 폴더의 이름과 경로 */
export interface RootDetail {
  alias: string | null
  folder: string
  /** 화면에 보이는 이름: 주 폴더는 문서 별칭, 가져온 폴더는 `@별칭` */
  label: string
  path: string | null
  /** 파일 하나만 가져온 곳 — folder 는 그 파일 이름, path 는 그 파일의 전체 경로 */
  file?: boolean
}
export interface RootsInfo {
  mounts: MountInfo[]
  recent: RecentMount[]
}
export interface FileData {
  path: string
  text: string
  mtime: number
  /** 디스크의 인코딩. 'utf-8' 이 아니면 (EUC-KR 등) 앱은 읽기 전용으로 연다 */
  encoding?: string
}
export interface ChangeEvent {
  type: 'change'
  /** rename: 트리가 바뀌었다 · change: 파일 내용만 바뀌었다 · rescan: 무엇이 바뀌었는지 모르니 다시 확인한다 */
  event: 'rename' | 'change' | 'rescan'
  path: string
}

/** 저장하려는 파일이 디스크에서 더 새로울 때 (낙관적 잠금 실패). 디스크 내용을 같이 돌려준다. */
export class ConflictError extends Error {
  constructor(public mtime: number, public text: string, public encoding = 'utf-8') {
    super('디스크의 파일이 더 새롭습니다')
    this.name = 'ConflictError'
  }
}

/** 복제할 자리에 이미 파일이 있다 — 앱은 다음 이름으로 다시 해 본다 (DESIGN §63) */
export class CopyTargetExistsError extends Error {
  constructor(public path: string) {
    super(`대상이 이미 있습니다: ${path}`)
    this.name = 'CopyTargetExistsError'
  }
}

/** 파일·폴더 접근. 구현은 File System Access API 하나 (lib/fsa/fsaBackend.ts) */
export interface Backend {
  /** root: 주 폴더 이름 · id: 레이아웃을 기억하는 열쇠 */
  info(): Promise<{ root: string; id: string }>
  tree(): Promise<{ root: string; entries: TreeEntry[]; mounts: MountTree[]; truncated: boolean }>
  /** 가져온 폴더 목록 · 최근 해제한 폴더 */
  roots(): Promise<RootsInfo>
  /** 사용자가 고른 폴더를 가져온다. 클릭 처리 안에서 불러야 권한을 물을 수 있다 */
  /** 폴더 또는 파일 하나를 원래 자리에서 `@별칭` 으로 연다 (파일은 DESIGN §28) */
  addRoot(handle: FileSystemDirectoryHandle | FileSystemFileHandle, opts?: { alias?: string; readOnly?: boolean; path?: string }): Promise<MountInfo>
  /** 이미 열려 있는 폴더(주 · 가져온) 안의 항목이면 그 앱 경로 (루트 자체는 '' 또는 `@별칭`). 아니면 null */
  pathOf(handle: FileSystemHandle): Promise<string | null>
  /** 최근 목록의 폴더를 다시 가져온다 */
  restoreRoot(alias: string): Promise<MountInfo>
  setRootReadOnly(alias: string, readOnly: boolean): Promise<MountInfo>
  removeRoot(alias: string): Promise<void>
  /** 최근 목록에서 지우기 */
  forgetRoot(alias: string): Promise<void>
  rootDetail(alias: string | null): RootDetail
  /** 별칭(주 폴더만)과 상세 경로를 고친다. 경로가 고른 폴더와 맞지 않으면 거부 */
  updateRoot(alias: string | null, info: { label?: string; path: string }): Promise<RootDetail>
  /** 앱 경로('' 은 주 폴더)의 전체 경로. 그 폴더의 상세 경로를 넣지 않았으면 full 이 null */
  localPath(path: string): { root: RootDetail; full: string | null }
  /** encoding: 짐작하지 않고 그 인코딩으로 읽는다 — 다른 인코딩으로 다시 열기 (DESIGN §55) */
  read(path: string, opts?: { encoding?: string }): Promise<FileData>
  /** 수정 시각 · 크기만 (내용은 읽지 않는다) — 바깥에서 바뀌었는지 볼 때, 폴더 격자의 목록 보기 (DESIGN §51). 파일이 없으면 거부 */
  stat(path: string): Promise<{ mtime: number; size?: number }>
  /** convert: UTF-8 이 아닌 파일을 UTF-8 로 바꿔 쓸 때만 true (그 외엔 덮어쓰기를 막는다) */
  write(path: string, text: string, baseMtime: number | null, opts?: { convert?: boolean }): Promise<{ mtime: number }>
  mkdir(path: string): Promise<void>
  /** 파일만. 폴더 이동 API 가 없어 폴더 이름은 탐색기에서 바꾼다 */
  rename(from: string, to: string): Promise<void>
  /** 파일만, 바이트 그대로 (인코딩 · EOL · BOM 보존, DESIGN §63). 대상이 있으면 `CopyTargetExistsError` 로 거부 */
  copy(from: string, to: string): Promise<void>
  remove(path: string, recursive?: boolean): Promise<void>
  /** 이미지 같은 원본 파일을 <img src> 로 쓸 수 있는 주소 (다 쓰면 revokeObjectURL) */
  rawUrl(path: string): Promise<string>
  /** 바이트를 새 파일로 (붙여 넣은 그림, DESIGN §65). 폴더는 만든다. 있는 파일은 덮어쓰지 않는다 */
  writeBinary(path: string, bytes: Uint8Array): Promise<void>
  /**
   * 파일을 바이트 그대로 새 자리로 복사 (그림을 함께 옮기기 · 예전 경로에서 가져오기, DESIGN §65). 주 폴더 ↔ 가져온 폴더도 된다.
   * 대상이 있으면 거부. S2 의 `copy` 와 같은 일 — 합칠 때 `copy` 로 바꾸고 이것은 지운다
   */
  copyBinary(from: string, to: string): Promise<void>
  /** 연 폴더 전체(가져온 폴더 포함)에서 이름이 같은 파일의 앱 경로 (대소문자 무시). 트리와 같은 폴더를 건너뛰고 같은 한도까지 훑는다 */
  findFiles(name: string): Promise<string[]>
  /** 변경을 실시간으로 받는가 (아니면 창에 포커스가 올 때와 몇 초마다 확인) */
  watching(): boolean
  subscribe(handler: (e: ChangeEvent) => void): () => void
}

let current: Backend | null = null
export function setBackend(b: Backend) {
  current = b
}
export function backend(): Backend {
  if (!current) throw new Error('backend 가 설정되지 않았습니다')
  return current
}
