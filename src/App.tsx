import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { backend, ConflictError, CopyTargetExistsError, setBackend, type MountInfo, type RootDetail, type TreeEntry } from './lib/backend'
import { FsaBackend } from './lib/fsa/fsaBackend'
import { currentWorkspaceId, listWorkspaces, queryRoot, saveWorkspace, setCurrentWorkspace, touchWorkspace, type Workspace as WorkspaceData } from './lib/fsa/workspace'
import { guessPath } from './lib/localPath'
import { splitRootPath } from './lib/roots.mjs'
import { checkForUpdate, UpdateButton } from './components/UpdateButton'
import { FolderInfoDialog } from './components/FolderInfoDialog'
import { ImportDialog } from './components/ImportDialog'
import type { RootAction } from './components/FileTree'
import { GrantScreen, StartScreen } from './components/StartScreen'
import { BootWait } from './components/CrashScreen'
import { NewDocDialog, type NewDocChoice } from './components/NewDocDialog'
import { fileNameOf, TEMPLATES_DIR, userTemplatePaths } from './lib/templates'
import { allCommands, commandByCombo, keysOf, registerCommands, runCommand, tip, useCommandsVersion } from './lib/commands'
import { comboFromEvent } from './lib/keys'
import { windowTitle } from './lib/title'
import { usePwa } from './lib/pwa'
import { toggleTheme, useTheme } from './lib/theme'
import { isTsvPath, store, useDirtyPaths } from './store/documents'
import { deriveSchema } from './lib/tsv/schema'
import { analyzeDto, checkDtoPath, defaultDtoClassName, dtoClassNameOf, dtoSkipNotes, hasDtoMarker, renderDto } from './lib/codegen/csharpDto'
import { dirOf, loadDtoPrefs, rememberDtoTarget } from './lib/codegen/dtoPrefs'
import { Workbench, type WorkbenchHandle } from './components/Workbench'
import { Palette, type PaletteItem } from './components/Palette'
import { HelpDialog } from './components/HelpDialog'
import { PatchNotesDialog } from './components/PatchNotesDialog'
import { announceVersion } from './lib/patchNotes'
import { KeyHints } from './components/KeyHints'
import { toggleKeyHints } from './lib/keyHints'
import { useVimMode, vimOn } from './lib/vimMode'
import { VimKeysDialog } from './components/VimKeysDialog'
import { DialogHost } from './components/DialogHost'
import { NoticeHost } from './components/NoticeHost'
import { askConfirm, askText, dialogOpen } from './lib/dialogs'
import { dismissAllNotices, dismissNotice, noticeList, notify, notifyError } from './lib/notices'
import { checkEntryPath, cleanEntryPath, nameStemRange } from './lib/names'
import { copyName } from './lib/fsa/names'
import { openAtLine, openPath, requestCell, requestLine, setTreeCursor, type LineTarget } from './lib/nav'
import { headingsOf, parseQuickOpen, tsvColumnAt } from './lib/quickOpen'
import { matchScore } from './lib/match'
import { SearchDialog, type SearchOpen } from './components/SearchDialog'
import { useTreeDrop } from './lib/treeDrop'
import { copyText } from './lib/copyText'
import { DOC_EXTS_LABEL, fileTypeOf } from './lib/filetypes.mjs'
import { recentCommands, recentFiles, recentRanks, recordRecentCommand } from './lib/recents'
import { forgetPinned, movePinned, togglePinned, usePins } from './lib/pins'
import { noteLineJump } from './lib/navHistory'
import { docMoved } from './lib/md/docAssets'
import { anchorOf, availableContextCommands, registerSpotReader, spotAt, type SpotAnchor } from './lib/contextMenu'

type Phase =
  | { kind: 'loading' }
  | { kind: 'unsupported' }
  | { kind: 'start' }
  | { kind: 'grant'; ws: WorkspaceData }
  | { kind: 'ready'; layoutId: string }

export default function App() {
  const [phase, setPhase] = useState<Phase>({ kind: 'loading' })

  const enter = useCallback((ws: WorkspaceData) => {
    setBackend(new FsaBackend(ws, { save: saveWorkspace }))
    void setCurrentWorkspace(ws.id)
    void touchWorkspace(ws)
    setPhase({ kind: 'ready', layoutId: ws.id })
  }, [])

  /** 권한이 모두 있으면 바로, 아니면 허용 화면으로. 권한 확인이 답하지 않아도(`'timeout'`) 허용 화면으로 (DESIGN §22 U14) */
  const open = useCallback(async (ws: WorkspaceData) => {
    const roots = [{ handle: ws.primary, readOnly: false }, ...ws.mounts]
    const states = await Promise.all(roots.map((r) => queryRoot(r.handle, r.readOnly)))
    if (states.includes('timeout')) console.warn('폴더 권한 확인이 답하지 않습니다 — 허용 화면으로 갑니다:', states)
    if (states.every((s) => s === 'granted')) enter(ws)
    else setPhase({ kind: 'grant', ws })
  }, [enter])

  const started = useRef(false)
  useEffect(() => {
    if (started.current) return
    started.current = true
    void (async () => {
      // 개발용 `?opfs` 는 폴더 선택 창을 쓰지 않으므로 지원 검사보다 앞에 둔다 (폴더 선택 API 가 없는 내장 브라우저에서도 돈다)
      if (import.meta.env.DEV && new URLSearchParams(location.search).has('opfs')) {
        const { devWorkspace } = await import('./lib/fsa/devSeed')
        setBackend(new FsaBackend(await devWorkspace(), { save: async () => {} }))
        setPhase({ kind: 'ready', layoutId: 'dev' })
        return
      }
      if (!('showDirectoryPicker' in window)) { setPhase({ kind: 'unsupported' }); return }
      const id = await currentWorkspaceId()
      const ws = id ? (await listWorkspaces()).find((w) => w.id === id) : undefined
      if (ws) await open(ws)
      else setPhase({ kind: 'start' })
    })().catch((e) => {
      console.warn('작업 공간을 읽지 못했습니다:', e)
      setPhase({ kind: 'start' })
    })
  }, [open])

  const screen = () => {
    switch (phase.kind) {
      case 'loading':
        // 오래 걸리면 안내 — 전에는 끝나지 않으면 검은 화면만 남았다 (DESIGN §22 U12)
        return <BootWait onSkip={() => setPhase({ kind: 'start' })} />
      case 'unsupported':
        return (
          <div className="app-message">
            <h1>JayDocs</h1>
            <p>이 브라우저는 로컬 폴더를 열 수 없습니다. Edge 또는 Chrome 에서 여세요.</p>
          </div>
        )
      case 'start':
        return <StartScreen onOpen={(ws) => void open(ws)} />
      case 'grant':
        return <GrantScreen key={phase.ws.id} workspace={phase.ws} onReady={() => enter(phase.ws)} onSwitch={() => setPhase({ kind: 'start' })} onOpen={(ws) => void open(ws)} />
      case 'ready':
        return <Workspace layoutId={phase.layoutId} />
    }
  }

  // 알림 줄과 대화상자는 어느 화면에서든 하나씩 (DESIGN §24.6)
  return (
    <>
      {screen()}
      <NoticeHost />
      <DialogHost />
    </>
  )
}

/** 알림 줄의 key — 같은 종류의 알림은 하나만 남는다 */
const FILE_NOTICE = 'file'
const UPDATE_NOTICE = 'update'
const DTO_NOTICE = 'dto'

/** 업데이트 확인 결과 (null 은 앞의 결과를 지운다) */
function updateNotice(msg: string | null) {
  if (msg) notify(msg, { key: UPDATE_NOTICE })
  else dismissNotice(UPDATE_NOTICE)
}

/** 트리에 있는 모든 경로(파일 · 폴더)를 소문자로 — 새 이름이 이미 있는지 볼 때 */
function lowerPaths(entries: TreeEntry[], out = new Set<string>()): Set<string> {
  for (const e of entries) {
    out.add(e.path.toLowerCase())
    if (e.type === 'dir') lowerPaths(e.children ?? [], out)
  }
  return out
}

/** 트리에서 그 폴더 아래에 보이는 파일들 */
function filesUnder(entries: TreeEntry[], dir: string): string[] {
  const prefix = dir + '/'
  return allFiles(entries).filter((p) => p.startsWith(prefix))
}


function allFiles(entries: TreeEntry[], out: string[] = []): string[] {
  for (const e of entries) {
    if (e.type === 'dir') allFiles(e.children ?? [], out)
    else out.push(e.path)
  }
  return out
}

type Overlay =
  | { kind: 'palette' }
  /** query: 검색 칸에 채울 글자 (Vim `:e 이름`, DESIGN §70) */
  | { kind: 'files'; query?: string }
  | { kind: 'help' }
  /** 새로운 것 — 패치 노트 (DESIGN §67) */
  | { kind: 'notes' }
  /** handle: 파일 트리에 끌어다 놓은 폴더 · 파일, pick: 처음 포커스를 둘 고르기 버튼 (DESIGN §28) */
  | { kind: 'import'; handle?: FileSystemDirectoryHandle | FileSystemFileHandle; pick?: 'folder' | 'file' }
  /** copyPath: 저장하고 이어서 전체 경로를 복사할 앱 경로 (상세 경로가 없어 경로 복사가 여기로 왔을 때) */
  | { kind: 'rootInfo'; root: RootDetail; guess: string; copyPath?: string }
  /** 새 문서 창 (DESIGN §25 SK8). dir: 트리에서 고른 폴더 */
  | { kind: 'newDoc'; dir: string }
  /** 맥락 메뉴 (DESIGN §40) — 연 때 계산한 자리의 명령 */
  | { kind: 'context'; title: string; items: PaletteItem[]; anchor: SpotAnchor }
  /** 전체 검색 (DESIGN §47). query: 빠른 열기의 "본문에서 찾기" 에서 넘긴 글자 */
  | { kind: 'search'; query?: string }
  /** Vim 키 충돌 고르기 (DESIGN §71). opener: 닫으면 포커스를 돌려줄 자리 */
  | { kind: 'vimKeys'; opener: Element | null }
  | null

/** 빠른 열기 목록의 특별한 줄 — 파일 경로와 겹치지 않게   으로 시작 */
const SEARCH_CONTENT = ' search'
const HEADING_NONE = ' none'

/** 그 창을 여는 명령 — 떠 있는 동안 같은 키를 다시 누르면 닫는다 (DESIGN §24.7 X5) */
const OVERLAY_COMMAND: Partial<Record<NonNullable<Overlay>['kind'], string>> = {
  palette: 'palette', files: 'fileSearch', help: 'help', notes: 'patchNotes', import: 'importFolder', newDoc: 'newFile', context: 'contextMenu', search: 'searchContent',
}
/** 찾아보는 창(팔레트 · 파일 검색 · 도움말)끼리는 서로의 키로 바로 넘어간다. 입력을 받는 창(가져오기 · 폴더 정보 · 연결 도우미)에서는 안 넘어간다 */
const LOOKUP_OVERLAYS = new Set(['palette', 'files', 'help', 'search'])
const LOOKUP_COMMANDS = new Set(['palette', 'fileSearch', 'help', 'searchContent'])
/** 창이 받지 않은 Ctrl+F · Ctrl+H 를 보낼 활성 문서의 명령 — 앞의 것부터 되는 것 하나 (DESIGN §45 RP5) */
const FIND_FALLBACK: Record<string, readonly string[]> = { 'Ctrl+F': ['editorFind', 'gridFind'], 'Ctrl+H': ['editorReplace', 'gridReplace'] }

/** 가져온 폴더 목록에서 화면이 쓰는 값만 — 같은지 볼 때 (안의 파일 목록은 뺀다) */
function mountsKey(mounts: readonly (MountInfo & { error?: string | null })[]) {
  return JSON.stringify(mounts.map((m) => [m.alias, m.folder, m.readOnly, m.truncated, m.path, m.file ?? false, m.error ?? null]))
}

function Workspace({ layoutId }: { layoutId: string }) {
  useCommandsVersion()
  const theme = useTheme()
  const app = usePwa()
  const [root, setRoot] = useState<string | null>(null)
  const [tree, setTree] = useState<TreeEntry[]>([])
  /** 고정 (DESIGN §49) — 파일 검색 빈 입력 맨 위 */
  const pins = usePins(layoutId)
  /** 가져온 폴더들 (트리를 읽을 때마다 갱신). null = 아직 모름 */
  const [mounts, setMounts] = useState<MountInfo[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [overlay, setOverlay] = useState<Overlay>(null)
  const bench = useRef<WorkbenchHandle>(null)
  /** 상단 막대의 Vim 단추 (DESIGN §62 V3) */
  const vim = useVimMode()
  const vimButton = useRef<HTMLButtonElement>(null)
  // Vim 단추의 맥락 메뉴 (Alt+Enter · 오른쪽 클릭, DESIGN §71) — 켜고 끄기 · 키 충돌 고르기
  useEffect(() => {
    const el = vimButton.current
    return el ? registerSpotReader(el, () => ({ zone: 'app', title: 'Vim 모드', vim: true, anchor: anchorOf(el) })) : undefined
  }, [])
  // 업데이트가 적용된 뒤 처음 뜰 때 한 번 — 새 버전을 알리고 패치 노트로 이끈다 (DESIGN §67). 처음 설치 · 같은 버전은 조용히
  useEffect(() => {
    const v = announceVersion()
    if (v) notify(`새 버전으로 업데이트됨 — ${v}`, { key: 'patchNotes', sticky: true, action: { label: '바뀐 것 보기', hint: "팔레트 '새로운 것 — 패치 노트' 와 같다", run: () => setOverlay({ kind: 'notes' }) } })
  }, [])
  /** 트리에서 마지막으로 고른 폴더 (새 파일·새 폴더 단축키의 기본 위치) — 트리가 고를 때마다 알려 준다 */
  const lastDir = useRef('')
  /** 지금 떠 있는 창 (오버레이) — 지연 콜백이 최신 값을 읽는다 */
  const overlayRef = useRef<Overlay>(null)
  overlayRef.current = overlay
  /** 지금 트리 — 이름 입력 창이 떠 있는 동안에도 최신 것으로 "이미 있는 이름" 을 본다 */
  const treeRef = useRef<TreeEntry[]>(tree)
  treeRef.current = tree
  /** 마지막으로 state 에 넣은 트리 · 가져온 폴더 목록 (JSON) — 내용이 같으면 state 를 바꾸지 않는다 */
  const lastTree = useRef<string | null>(null)
  const lastMounts = useRef<string | null>(null)

  const refreshTree = useCallback(async () => {
    try {
      const t = await backend().tree()
      // 가져온 폴더는 주 폴더 항목들 뒤에 `@별칭` 노드로 붙인다
      const all: TreeEntry[] = [
        ...t.entries,
        ...t.mounts.map((m): TreeEntry => ({
          type: 'dir', name: `@${m.alias}`, path: `@${m.alias}`, children: m.entries,
          mount: { alias: m.alias, folder: m.folder, readOnly: m.readOnly, truncated: m.truncated, path: m.path, file: m.file },
        })),
      ]
      // 창에 포커스가 돌아올 때마다 여기로 온다. 새 배열을 그대로 넣으면 바뀐 것이 없어도 Workspace 아래가 통째로 다시 그려진다 —
      // 내용이 같으면 state 를 그대로 둔다 (DESIGN §24.7 X8). 스토어는 스스로 달라진 것만 알린다
      const treeJson = JSON.stringify(all)
      if (treeJson !== lastTree.current) { lastTree.current = treeJson; setTree(all) }
      store.setTree(all)
      store.setMounts(t.mounts)
      const mountsJson = mountsKey(t.mounts)
      if (mountsJson !== lastMounts.current) { lastMounts.current = mountsJson; setMounts(t.mounts) }
      const problems = t.mounts.filter((m) => m.error).map((m) => `@${m.alias}: ${m.error}`)
      if (t.truncated) problems.unshift('항목이 너무 많아 트리에 일부만 보입니다')
      setError(problems.length ? problems.join(' · ') : null)
    } catch (e) {
      setError((e as Error).message)
    }
  }, [])

  // 레이아웃 복원 뒤 처음 한 번: 이제 없는 가져온 폴더의 탭은 닫는다 (해제됨, 드라이브 빠짐)
  const staleChecked = useRef(false)
  useEffect(() => {
    if (staleChecked.current || mounts === null || !root || !bench.current) return
    staleChecked.current = true
    const known = new Set(mounts.map((m) => m.alias))
    const gone = new Set<string>()
    for (const p of bench.current.openPaths()) {
      const { alias } = splitRootPath(p)
      if (alias !== null && !known.has(alias)) gone.add(alias)
    }
    for (const a of gone) bench.current.closePaths(`@${a}`, true)
    if (gone.size) notify(`가져온 폴더가 없어 탭을 닫았습니다: ${[...gone].map((a) => `@${a}`).join(', ')}`)
  }, [mounts, root])

  useEffect(() => {
    backend().info().then((i) => {
      setRoot(i.root)
    }).catch((e) => setError((e as Error).message))
    void refreshTree()
  }, [refreshTree])

  // 파일 변경 알림: 열린 문서는 스토어가, 트리는 이름 변경(생성·삭제·이동)일 때 다시 읽는다.
  useEffect(() => {
    let timer: number | undefined
    const scheduleTree = () => {
      window.clearTimeout(timer)
      timer = window.setTimeout(() => void refreshTree(), 300)
    }
    const unsubscribe = backend().subscribe((e) => {
      if (e.event === 'rescan') {
        void store.recheckOpen()
        scheduleTree()
        return
      }
      void store.handleExternal(e)
      if (e.event === 'rename') scheduleTree()
    })
    return () => { unsubscribe(); window.clearTimeout(timer) }
  }, [refreshTree])

  // ---- 새 파일 · 새 폴더 · 이름 바꾸기 · 지우기 (DESIGN §24.6)
  // 이름은 앱 대화상자로 받는다. 검사와 실제 동작을 창의 submit 안에서 해, 안 되면 창을 닫지 않고 칸 아래에 이유를 보인다.
  // 창이 떠 있는 동안 트리 · 문서 상태가 바뀔 수 있어 submit 안에서 (ref 와 스토어로) 다시 읽는다.
  const pathTaken = (lower: string) => lowerPaths(treeRef.current).has(lower)

  /**
   * 읽기 전용으로 가져온 폴더 안이면 알림 줄로 알리고 true — 대화상자를 띄우기 **전에** 막는다 (DESIGN §24.7 X9).
   * 예전에는 이름을 다 치고 확인을 누른 뒤에야 백엔드가 거부했다. 마지막 판단은 여전히 백엔드가 한다.
   */
  const blockedReadOnly = (path: string, what: string) => {
    const problem = readOnlyProblem(path, what)
    if (problem === null) return false
    notifyError(problem, { key: FILE_NOTICE })
    return true
  }

  /** `blockedReadOnly` 의 이유만 — 창 안에서 친 경로를 검사할 때 (칸 아래에 보인다) */
  const readOnlyProblem = (path: string, what: string): string | null => {
    const { alias } = splitRootPath(path)
    // 파일 하나만 가져온 곳은 그 파일을 고치는 것만 된다 (DESIGN §28)
    if (store.inFileRoot(path)) return `파일 하나만 가져온 곳(@${alias})에서는 ${what} 수 없습니다 — 원래 폴더에서 하세요`
    if (store.readOnlyReason(path) !== 'mount') return null
    return `읽기 전용으로 가져온 폴더(@${alias})에서는 ${what} 수 없습니다. 고치려면 트리에서 그 폴더를 오른쪽 클릭 → 읽기 전용 끄기`
  }

  /** 새 문서 창을 연다 (DESIGN §25 SK8). 이름 검사 · 만들기는 창의 Enter 에서 `createDoc` 이 한다 */
  const newFile = useCallback((dir: string) => {
    if (blockedReadOnly(dir, '파일을 만들')) return
    setOverlay({ kind: 'newDoc', dir })
  }, [])

  /** 새 문서 창의 만들기. 문제가 있으면 그 이유(창은 닫히지 않고 칸 아래에 보인다), 되면 null */
  const createDoc = useCallback(async (path: string, choice: NewDocChoice): Promise<string | null> => {
    const problem = checkEntryPath(path, { kind: 'file', exists: pathTaken })
    if (problem) return problem
    let text = choice.body ?? ''
    if (choice.path) {
      // 내 템플릿은 읽은 글을 그대로 쓴다 — UTF-8 파일은 BOM · 줄바꿈까지 바이트가 같다 (DESIGN §25 SK9)
      try {
        const f = await backend().read(choice.path)
        if ((f.encoding ?? 'utf-8') !== 'utf-8') return `UTF-8 이 아닌 템플릿은 쓸 수 없습니다: ${choice.path}`
        text = f.text
      } catch (e) {
        return `템플릿을 읽지 못했습니다: ${(e as Error).message}`
      }
    }
    try {
      await backend().write(path, text, null)
    } catch (e) {
      // 트리에 안 보이던 파일과 겹치면 백엔드가 충돌로 막는다 (덮어쓰지 않는다)
      return e instanceof ConflictError ? `이미 있는 파일입니다: ${path}` : `만들지 못했습니다: ${(e as Error).message}`
    }
    setOverlay(null)
    dismissNotice(FILE_NOTICE)
    await refreshTree()
    // 만든 문서의 편집기로 포커스 — 바로 칠 수 있게 (DESIGN §24.7 X4). 창이 돌려준 포커스(트리 등)보다 뒤에 온다
    bench.current?.openFile(path, true)
    return null
  }, [refreshTree])

  /** 새 문서 창에서 이름 끝에 `/` 를 쳤을 때 — 폴더를 만든다 (DESIGN §43, K3). 막힘 · 검사는 새 문서 · 새 폴더와 같다 */
  const createFolderFromDialog = useCallback(async (path: string): Promise<string | null> => {
    const problem = checkEntryPath(path, { kind: 'dir', exists: pathTaken }) ?? readOnlyProblem(path, '폴더를 만들')
    if (problem) return problem
    try {
      await backend().mkdir(path)
    } catch (e) {
      return `만들지 못했습니다: ${(e as Error).message}`
    }
    setOverlay(null)
    dismissNotice(FILE_NOTICE)
    await refreshTree()
    notify(`폴더를 만들었습니다: ${path}`, { key: FILE_NOTICE })
    return null
  }, [refreshTree])

  /** 지금 문서(저장 전 편집 포함)를 주 폴더의 `_templates/` 에 쓴다 (DESIGN §25 SK10). 겹치면 덮어쓰지 않는다 */
  const saveAsTemplate = useCallback(async () => {
    const src = bench.current?.activePath()
    if (!src) return
    if (store.fileText(src) === null) { notifyError('문서를 아직 읽는 중입니다', { key: FILE_NOTICE }); return }
    // 이미 있는 폴더는 그 이름(대소문자) 그대로 쓴다
    const dir = treeRef.current.find((e) => e.type === 'dir' && !e.mount && e.path.toLowerCase() === TEMPLATES_DIR)?.path ?? TEMPLATES_DIR
    const name = fileNameOf(src)
    const saved: { path: string | null } = { path: null }
    await askText({
      title: '현재 문서를 템플릿으로 저장',
      label: `이름 (주 폴더의 ${dir}/ 아래)`,
      hint: '새 문서 창의 "내 템플릿" 줄에 뜹니다. 저장하지 않은 편집도 들어갑니다',
      value: name,
      select: nameStemRange(name),
      okLabel: '저장',
      submit: async (input) => {
        const n = cleanEntryPath(input)
        if (n.includes('/')) return `이름에 / 를 쓸 수 없습니다 — ${dir}/ 바로 아래 파일만 템플릿으로 뜹니다`
        const path = n === '' ? '' : `${dir}/${n}`
        const problem = checkEntryPath(path, { kind: 'file', exists: pathTaken })
        if (problem) return problem
        const text = store.fileText(src)
        if (text === null) return '문서가 닫혔습니다'
        try {
          await backend().write(path, text, null)
        } catch (e) {
          return e instanceof ConflictError ? `이미 있는 파일입니다: ${path}` : `저장하지 못했습니다: ${(e as Error).message}`
        }
        saved.path = path
        return null
      },
    })
    if (!saved.path) return
    await refreshTree()
    notify(`템플릿으로 저장했습니다: ${saved.path} — 새 문서 창(${keysOf('newFile') ?? '새 파일'})의 "내 템플릿" 에 뜹니다`, { key: FILE_NOTICE })
  }, [refreshTree])

  /**
   * 지금 표의 머리글로 C# DTO 클래스(.cs)를 만든다 (DESIGN §26). 저장 전 편집도 들어간다.
   * 경로는 표마다 한 번 묻고 기억한다 — 그 뒤로는 묻지 않고 덮어쓴다. askPath 면 다시 묻는다.
   * JayDocs 가 만든 파일(표식)만 묻지 않고 덮어쓰고, 내용이 같으면 쓰지 않는다 (Unity 가 다시 컴파일하지 않게).
   */
  const exportDto = useCallback(async (askPath: boolean) => {
    const src = bench.current?.activePath()
    if (!src || !isTsvPath(src)) return
    const doc = store.get(src)
    if (!doc || doc.kind !== 'tsv' || doc.status !== 'ready') { notifyError('표를 아직 읽는 중입니다', { key: DTO_NOTICE }); return }
    const table = doc.table
    const schema = deriveSchema(table, src, store.fieldFiles())
    const model = analyzeDto(table.rows.map((r) => r.cells), (header, c) => (schema.typed && schema.columns[c]?.name === header.trim() ? schema.columns[c].description : null))
    if (model.headerRow === null) { notifyError('머리글 행을 찾지 못했습니다 — `#` 로 시작하지 않는 첫 줄이 머리글입니다', { key: DTO_NOTICE }); return }
    if (model.fields.length === 0) { notifyError('필드로 만들 열이 없습니다', { items: dtoSkipNotes(model), key: DTO_NOTICE }); return }

    const checkTarget = (path: string): string | null => {
      const problem = checkEntryPath(path, { kind: 'dir', exists: () => false }) ?? checkDtoPath(path)
      if (problem) return problem
      if (model.fields.some((f) => f.header === dtoClassNameOf(path))) return `클래스 이름이 열 이름 "${dtoClassNameOf(path)}" 과 같습니다 — C# 에서는 같은 이름을 쓸 수 없습니다`
      if (store.readOnlyReason(path) === 'mount') return `읽기 전용으로 가져온 폴더(@${splitRootPath(path).alias})에는 쓸 수 없습니다 — 트리에서 그 폴더를 오른쪽 클릭 → 읽기 전용 끄기`
      return null
    }

    const prefs = loadDtoPrefs(layoutId)
    const known = prefs.files[src]
    let target: string | null = !askPath && known && checkTarget(known) === null ? known : null
    if (!target) {
      const dir = prefs.dir ?? dirOf(src)
      const initial = known ?? `${dir ? `${dir}/` : ''}${defaultDtoClassName(src)}.cs`
      const picked: { path: string | null } = { path: null }
      await askText({
        title: 'C# DTO 내보내기',
        label: '만들 .cs 파일의 경로',
        hint: '파일 이름이 클래스 이름이 됩니다. 가져온 폴더는 @별칭/… 로 적습니다 (예: @MyGame/Assets/Scripts/Data/EnemyDTO.cs). 이 표의 경로로 기억해 다음부터는 묻지 않고 덮어씁니다',
        value: initial,
        select: nameStemRange(initial),
        okLabel: '내보내기',
        submit: (input) => {
          const path = cleanEntryPath(input)
          const problem = checkTarget(path)
          if (problem) return problem
          picked.path = path
          return null
        },
      })
      target = picked.path
      if (!target) return
    }

    // 이미 있는 파일: 줄바꿈 · BOM 을 따르고, JayDocs 가 만든 것이 아니면 묻는다
    let existing: { text: string; mtime: number } | null = null
    try { existing = await backend().read(target) } catch { existing = null }
    if (existing && !hasDtoMarker(existing.text)) {
      const ok = await askConfirm({
        title: 'C# DTO 내보내기',
        message: `"${target}" 는 JayDocs 가 만든 파일이 아닙니다 (자동 생성 표식이 없습니다). 덮어쓰면 지금 내용은 사라집니다. 덮어쓸까요?`,
        okLabel: '덮어쓰기',
        danger: true,
      })
      if (!ok) return
    }
    const bom = existing?.text.charCodeAt(0) === 0xfeff
    const eol = existing ? (existing.text.includes('\r\n') ? '\r\n' : '\n') : table.eol
    const className = dtoClassNameOf(target)
    const code = (bom ? '﻿' : '') + renderDto(model, { className, source: src.split('/').pop() ?? src, eol })
    const count = (t: string) => model.fields.filter((f) => f.type === t).length
    const summary = `${className} — 필드 ${model.fields.length}개 (int ${count('int')} · float ${count('float')} · string ${count('string')})`
    const skipped = dtoSkipNotes(model).map((n) => `넣지 않은 열: ${n}`)
    if (existing && existing.text === code) {
      rememberDtoTarget(layoutId, src, target)
      notify(`바뀐 것이 없어 다시 쓰지 않았습니다: ${target} · ${summary}`, { items: skipped, key: DTO_NOTICE })
      return
    }
    try {
      await backend().write(target, code, existing ? existing.mtime : null)
    } catch (e) {
      // 읽지는 못했는데 파일은 있는 경우(너무 큰 파일 등) — 백엔드가 충돌로 막는다. 덮어쓰지 않는다
      notifyError(e instanceof ConflictError ? `"${target}" 이 이미 있는데 읽지 못했거나 그 사이에 바뀌었습니다 — 덮어쓰지 않았습니다. 다시 내보내 보세요` : `내보내지 못했습니다: ${(e as Error).message}`, { key: DTO_NOTICE })
      return
    }
    rememberDtoTarget(layoutId, src, target)
    notify(`C# DTO 를 ${existing ? '덮어썼습니다' : '만들었습니다'}: ${target} · ${summary}`, { items: skipped, key: DTO_NOTICE })
    // 주 폴더에 새 폴더가 생겼을 수 있다 (.cs 는 트리에 보이지 않는다)
    void refreshTree()
  }, [layoutId, refreshTree])

  const newFolder = useCallback(async (dir: string) => {
    if (blockedReadOnly(dir, '폴더를 만들')) return
    const initial = dir ? `${dir}/새 폴더` : '새 폴더'
    const made: { path: string | null } = { path: null }
    await askText({
      title: '새 폴더',
      label: '경로',
      value: initial,
      select: nameStemRange(initial),
      okLabel: '만들기',
      submit: async (input) => {
        const path = cleanEntryPath(input)
        const problem = checkEntryPath(path, { kind: 'dir', exists: pathTaken })
        if (problem) return problem
        try {
          await backend().mkdir(path)
        } catch (e) {
          return `만들지 못했습니다: ${(e as Error).message}`
        }
        made.path = path
        return null
      },
    })
    if (made.path) await refreshTree()
  }, [refreshTree])

  /** 경로 아래에 저장하지 않은 문서가 있으면 그 목록 */
  const dirtyUnder = (path: string, isDir: boolean) =>
    [...store.dirtyPaths()].filter((p) => p === path || (isDir && p.startsWith(path + '/')))

  const rename = useCallback(async (path: string, isDir: boolean) => {
    if (isDir) { notifyError('폴더 이름은 탐색기에서 바꾸세요. 트리는 자동으로 따라옵니다.', { key: FILE_NOTICE }); return }
    if (blockedReadOnly(path, '이름을 바꿀')) return
    const dirty = dirtyUnder(path, false)
    if (dirty.length) { notifyError('이름을 바꾸기 전에 먼저 저장하세요', { items: dirty, key: FILE_NOTICE }); return }
    const moved: { to: string | null } = { to: null }
    await askText({
      title: '이름 바꾸기 / 옮기기',
      label: '파일의 새 경로',
      hint: '폴더 부분을 바꾸면 그 폴더로 옮겨집니다',
      value: path,
      // 확장자 앞의 이름만 선택 — 바로 치면 폴더와 확장자는 남는다
      select: nameStemRange(path),
      okLabel: '바꾸기',
      submit: async (input) => {
        const next = cleanEntryPath(input)
        if (next === path) return null // 그대로면 아무것도 하지 않고 닫는다
        const problem = checkEntryPath(next, { kind: 'file', exists: pathTaken, current: path })
        if (problem) return problem
        if (store.isDirty(path)) return '저장하지 않은 변경이 있습니다 — 먼저 저장하세요'
        try {
          await backend().rename(path, next)
        } catch (e) {
          return `바꾸지 못했습니다: ${(e as Error).message}`
        }
        moved.to = next
        return null
      },
    })
    if (!moved.to) return
    dismissNotice(FILE_NOTICE)
    void docMoved(path, moved.to) // 이름 바꾸기 기록 · 다른 폴더로 옮겼으면 그림도 함께 (DESIGN §65)
    bench.current?.renamePaths(path, moved.to, false)
    movePinned(layoutId, path, moved.to) // 고정은 새 경로로 (DESIGN §49)
    await refreshTree()
    // 트리 커서를 바뀐 파일에 둔다 — 안 그러면 커서가 사라져 ↓ 가 맨 위부터 간다 (TC-807)
    setTreeCursor(moved.to)
  }, [refreshTree, layoutId])

  /**
   * 파일 복제 (DESIGN §63). 같은 폴더에 `이름 복사본.md` — 묻지 않는다(F2 로 바로 바꾼다). 트리 커서는 복제본으로, 열지 않는다.
   * 디스크의 바이트를 복사하니 저장 안 한 변경은 들어가지 않는다 — 이름 바꾸기처럼 먼저 저장하게 한다
   */
  const duplicate = useCallback(async (path: string, isDir: boolean) => {
    if (isDir) { notifyError('폴더는 복제할 수 없습니다 — 파일만 복제합니다', { key: FILE_NOTICE }); return }
    if (blockedReadOnly(path, '복제할')) return
    if (store.isDirty(path)) { notifyError('복제하기 전에 먼저 저장하세요', { items: [path], key: FILE_NOTICE }); return }
    const dir = path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : ''
    const name = path.slice(dir ? dir.length + 1 : 0)
    // 트리에 안 보이는 같은 이름(가져온 폴더의 잘린 트리 등)은 백엔드가 거부한다 — 다음 이름으로 다시
    const tried = new Set<string>()
    const taken = (lower: string) => tried.has(lower) || pathTaken(dir ? `${dir.toLowerCase()}/${lower}` : lower)
    for (let i = 0; i < 50; i++) {
      const copy = copyName(name, taken)
      const to = dir ? `${dir}/${copy}` : copy
      try {
        await backend().copy(path, to)
      } catch (e) {
        if (e instanceof CopyTargetExistsError) { tried.add(copy.toLowerCase()); continue }
        notifyError(`복제하지 못했습니다: ${(e as Error).message}`, { key: FILE_NOTICE })
        return
      }
      await refreshTree()
      setTreeCursor(to)
      notify(`복제함: ${copy} — 이름 바꾸기 ${keysOf('treeRename') ?? 'F2'}`, { key: FILE_NOTICE })
      return
    }
    notifyError('복제하지 못했습니다: 쓸 수 있는 이름을 찾지 못했습니다', { key: FILE_NOTICE })
  }, [refreshTree])

  const remove = useCallback(async (path: string, isDir: boolean) => {
    const blocked = () => {
      const dirty = dirtyUnder(path, isDir)
      if (dirty.length) notifyError('저장하지 않은 문서가 있습니다. 먼저 저장하거나 닫으세요', { items: dirty, key: FILE_NOTICE })
      return dirty.length > 0
    }
    if (blockedReadOnly(path, '지울') || blocked()) return
    const inside = isDir ? filesUnder(treeRef.current, path) : []
    const ok = await askConfirm({
      title: isDir ? '폴더 지우기' : '파일 지우기',
      message: isDir ? `폴더 "${path}" 와 그 안의 모든 파일을 지웁니다. 휴지통으로 가지 않습니다. 계속할까요?` : `"${path}" 를 지웁니다. 휴지통으로 가지 않습니다. 계속할까요?`,
      items: inside,
      itemsLabel: `트리에 보이는 문서 ${inside.length}개 — 트리에 안 보이는 파일(그림 등)도 함께 지워집니다`,
      okLabel: '지우기',
      danger: true,
    })
    // 창이 떠 있는 동안 저장 안 한 문서가 생겼을 수 있다 — 다시 본다
    if (!ok || blocked()) return
    try {
      await backend().remove(path, isDir)
      dismissNotice(FILE_NOTICE)
      bench.current?.closePaths(path, isDir)
      forgetPinned(layoutId, path) // 지운 것은 고정에서도 뺀다 (DESIGN §49)
      await refreshTree()
    } catch (e) {
      notifyError(`지우지 못했습니다: ${(e as Error).message}`, { key: FILE_NOTICE })
    }
  }, [refreshTree, layoutId])

  // ---- 가져온 폴더
  const unmount = useCallback(async (alias: string) => {
    const dirty = dirtyUnder(`@${alias}`, true)
    if (dirty.length) { notifyError('저장하지 않은 문서가 있습니다. 먼저 저장하거나 닫으세요', { items: dirty, key: FILE_NOTICE }); return }
    try {
      bench.current?.closePaths(`@${alias}`, true)
      await backend().removeRoot(alias)
      await refreshTree()
      notify(`가져오기를 해제했습니다: @${alias} — 파일은 그대로이고, 가져오기 창의 "최근" 에서 다시 가져올 수 있습니다`, { key: FILE_NOTICE })
    } catch (e) {
      notifyError(`해제하지 못했습니다: ${(e as Error).message}`, { key: FILE_NOTICE })
    }
  }, [refreshTree])

  // 읽기 전용을 끌 때 브라우저에 쓰기 권한을 묻는다 — 클릭 직후여야 하므로 그 앞에 대화상자를 끼우지 않는다 (실패만 알림 줄로)
  const toggleReadOnly = useCallback(async (alias: string) => {
    const m = mounts?.find((x) => x.alias === alias)
    if (!m) return
    if (!m.readOnly) {
      const dirty = dirtyUnder(`@${alias}`, true)
      if (dirty.length) { notifyError('읽기 전용으로 바꾸기 전에 저장하세요', { items: dirty, key: FILE_NOTICE }); return }
    }
    try {
      await backend().setRootReadOnly(alias, !m.readOnly)
      dismissNotice(FILE_NOTICE)
      await refreshTree()
    } catch (e) {
      notifyError(`바꾸지 못했습니다: ${(e as Error).message}`, { key: FILE_NOTICE })
    }
  }, [mounts, refreshTree])

  // ---- 폴더 정보 · 전체 경로 복사
  /**
   * 폴더 정보 창. 넣은 적 없는 경로는 아는 경로 옆에 있다고 보고 미리 채운다.
   * copyPath: 전체 경로 복사를 하려는데 상세 경로가 없어 온 것 — 저장하면 그 경로를 복사한다 (DESIGN §21 · §30)
   */
  const editRoot = useCallback(async (alias: string | null, copyPath?: string) => {
    const root = backend().rootDetail(alias)
    const known = backend().rootDetail(null).path ?? (await listWorkspaces()).find((w) => w.path)?.path
    setOverlay({ kind: 'rootInfo', root, guess: !root.path && known ? guessPath(known, root.folder) : '', copyPath })
  }, [])

  const copyLocalPath = useCallback((full: string) => {
    setOverlay(null)
    // 막히면 경로를 알림에 남겨 손으로 복사하게 한다
    void copyText(full).then((ok) => ok
      ? notify(`경로를 복사했습니다: ${full}`, { key: FILE_NOTICE })
      : notifyError(`브라우저가 클립보드 쓰기를 막았습니다 — 아래 경로를 직접 복사하세요`, { items: [full], key: FILE_NOTICE }))
  }, [])

  /**
   * 전체 경로 복사. 브라우저는 폴더의 전체 경로를 알려 주지 않는다 — 사용자가 한 번 넣은 상세 경로(폴더마다 기억)로 만든다.
   * 아직 없으면 그 폴더의 경로를 묻는 창을 띄우고, 저장하면 이어서 복사한다
   */
  const copyPathOf = useCallback((path: string) => {
    const { root, full } = backend().localPath(path)
    if (full) copyLocalPath(full)
    else void editRoot(root.alias, path)
  }, [editRoot, copyLocalPath])

  const rootAction = useCallback((action: RootAction, path: string) => {
    const alias = splitRootPath(path).alias
    if (action === 'refresh') void refreshTree()
    else if (action === 'copyPath') copyPathOf(path)
    else if (action === 'editRoot') void editRoot(backend().localPath(path).root.alias)
    else if (alias !== null && action === 'unmount') void unmount(alias)
    else if (alias !== null && action === 'toggleReadOnly') void toggleReadOnly(alias)
  }, [refreshTree, unmount, toggleReadOnly, copyPathOf, editRoot])

  const onImported = useCallback(async (m: MountInfo) => {
    setOverlay(null)
    await refreshTree()
    notify(`가져왔습니다: @${m.alias}${m.readOnly ? ' (읽기 전용)' : ''} — ${m.folder}`, { key: FILE_NOTICE })
    runCommand('focusTree')
  }, [refreshTree])

  /**
   * 파일 탐색기에서 파일 트리에 끌어다 놓은 것 (DESIGN §28). 하나씩 — 여럿이면 첫 항목만.
   * 이미 열려 있는 폴더 안의 것이면 가져오지 않고 그 자리로 간다(파일은 열고, 폴더는 트리 커서). 아니면 가져오기 창을 그것으로 연다.
   */
  const onTreeDrop = useCallback(async (handles: FileSystemHandle[]) => {
    if (dialogOpen() || overlayRef.current) return
    const first = handles[0] as FileSystemDirectoryHandle | FileSystemFileHandle
    if (handles.length > 1) notify(`하나씩 가져옵니다 — ${first.name} 만 골랐습니다`, { key: FILE_NOTICE })
    else dismissNotice(FILE_NOTICE)
    if (first.kind === 'file' && !fileTypeOf(first.name)) {
      notifyError(`여는 문서 형식이 아닙니다: ${first.name} — ${DOC_EXTS_LABEL}`, { key: FILE_NOTICE })
      return
    }
    const known = await backend().pathOf(first).catch(() => null)
    if (known === null) { setOverlay({ kind: 'import', handle: first }); return }
    if (first.kind === 'file') { bench.current?.openFile(known, true); return }
    setTreeCursor(known)
    runCommand('focusTree')
    notify(`이미 열려 있는 폴더입니다: ${known || '(문서 폴더)'}`, { key: FILE_NOTICE })
  }, [])
  const dropOver = useTreeDrop((hs) => void onTreeDrop(hs), () => notify('파일 트리에 놓으면 가져옵니다 — 원래 자리에서 @별칭 으로 엽니다', { key: FILE_NOTICE }))
  // 트리 위로 끌고 있으면 트리를 칠한다 (CSS: :root[data-drop])
  useEffect(() => {
    if (dropOver) document.documentElement.dataset.drop = dropOver
    else delete document.documentElement.dataset.drop
  }, [dropOver])

  const switchFolder = useCallback(async () => {
    if (store.anyDirty()) { notifyError('저장하지 않은 문서가 있습니다. 먼저 저장하세요.', { items: [...store.dirtyPaths()], key: FILE_NOTICE }); return }
    await setCurrentWorkspace(null)
    location.reload()
  }, [])

  const applyUpdate = useCallback(() => {
    if (store.anyDirty()) { notifyError('저장하지 않은 문서가 있습니다. 저장한 뒤 적용하세요.', { items: [...store.dirtyPaths()], key: UPDATE_NOTICE }); return }
    app.applyUpdate()
  }, [app])

  // 가져온 폴더마다 팔레트 명령 (해제 · 읽기 전용 전환)
  useEffect(() => registerCommands((mounts ?? []).flatMap((m) => [
    { id: `unmount:${m.alias}`, label: `가져온 폴더 해제 — @${m.alias}`, run: () => void unmount(m.alias) },
    { id: `toggleReadOnly:${m.alias}`, label: `${m.readOnly ? '읽기 전용 끄기' : '읽기 전용 켜기'} — @${m.alias}`, run: () => void toggleReadOnly(m.alias) },
    { id: `editRoot:${m.alias}`, label: `가져온 ${m.file ? '파일' : '폴더'} 상세 경로 편집 — @${m.alias}`, run: () => void editRoot(m.alias) },
  ])), [mounts, unmount, toggleReadOnly, editRoot])

  // ---- 맥락 메뉴 (Alt+Enter · Shift+F10 · 오른쪽 클릭, DESIGN §40). 자리 판단은 lib/contextMenu.ts, 항목은 등록부의 명령
  /** 메뉴를 연 자리 — 닫으면 포커스를 여기로 돌린다 */
  const contextOrigin = useRef<HTMLElement | null>(null)
  /** 팔레트를 열기 전의 포커스 — 팔레트에서 "맥락 메뉴" 를 고르면 그 자리의 메뉴 */
  const beforeOverlay = useRef<Element | null>(null)
  /** 마지막으로 키보드로 메뉴를 연 때 — Shift+F10 · 메뉴 키 뒤에 브라우저가 이어서 내는 contextmenu 를 삼킨다 */
  const lastContextAt = useRef(0)
  /** target 의 자리 메뉴를 연다. point: 오른쪽 클릭한 화면 자리 (키보드면 null — 커서 · 셀 · 트리 항목 옆에) */
  const openContext = useCallback((target: Element | null, point: SpotAnchor | null) => {
    if (dialogOpen()) return
    if (!point) lastContextAt.current = Date.now()
    const spot = spotAt(target, point)
    // 셀 편집 중의 Alt+Enter 는 칸 안 줄바꿈이라 그리드가 먼저 받는다 — 여기 오는 것은 편집 중 오른쪽 클릭뿐
    if (spot.zone === 'grid' && spot.editing) return
    const cmds = availableContextCommands(spot)
    if (!cmds.length) { notify('이 자리에서 쓸 수 있는 명령이 없습니다 — 모든 명령은 명령 팔레트에', { key: 'context' }); return }
    const ae = document.activeElement
    contextOrigin.current = ae instanceof HTMLElement && ae !== document.body ? ae : target instanceof HTMLElement ? target : null
    const anchor = point ?? spot.anchor ?? anchorOf(target) ?? { x: Math.max(8, window.innerWidth / 2 - 190), y: window.innerHeight * 0.15 }
    setOverlay({ kind: 'context', title: spot.title, items: cmds.map((c) => ({ id: c.id, label: c.label, hint: c.keys })), anchor })
  }, [])
  /** 팔레트 명령 "맥락 메뉴" · Alt+Enter — 지금 포커스의 자리. 팔레트에서 골랐으면 팔레트를 열기 전 자리로 돌아가서 */
  const contextMenuHere = useCallback(() => {
    const ae = document.activeElement
    if (ae && ae !== document.body && !ae.closest('.overlay')) { openContext(ae, null); return }
    const before = beforeOverlay.current
    window.setTimeout(() => {
      if (before instanceof HTMLElement && before.isConnected) before.focus({ preventScroll: true })
      openContext(document.activeElement === document.body ? null : document.activeElement, null)
    }, 0)
  }, [openContext])
  /** Vim 단추 오른쪽 클릭 = 그 단추의 맥락 메뉴 (막대의 다른 자리는 브라우저 메뉴 그대로) */
  const onVimContextMenu = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (e.shiftKey) return
    e.preventDefault()
    if (Date.now() - lastContextAt.current < 400 || dialogOpen() || overlayRef.current) return
    openContext(e.currentTarget, { x: e.clientX, y: e.clientY })
  }

  /** Vim 키 충돌 고르기 (DESIGN §71) — 닫으면 연 자리로. 팔레트에서 열었으면 팔레트를 열기 전 자리 */
  const openVimKeys = useCallback(() => {
    const ae = document.activeElement
    setOverlay({ kind: 'vimKeys', opener: ae && ae !== document.body && !ae.closest('.overlay') ? ae : beforeOverlay.current })
  }, [])
  const closeVimKeys = useCallback((opener: Element | null) => {
    setOverlay(null)
    // 창이 사라진 뒤에 — 떠 있는 동안은 창이 포커스를 도로 가져간다
    window.setTimeout(() => {
      if (overlayRef.current) return
      if (opener instanceof HTMLElement && opener.isConnected && opener.offsetParent !== null) opener.focus({ preventScroll: true })
      else runCommand('focusEditor')
    }, 0)
  }, [])

  // 오른쪽 클릭 = 같은 메뉴. Shift+오른쪽 클릭과 입력 칸(찾기 막대 · 이름 칸 …)은 브라우저 메뉴 그대로 (붙여넣기 · 맞춤법)
  useEffect(() => {
    const onContextMenu = (e: MouseEvent) => {
      if (e.shiftKey || e.defaultPrevented) return
      if (Date.now() - lastContextAt.current < 400) { e.preventDefault(); return }
      if (dialogOpen() || overlayRef.current) return
      const t = e.target as Element
      if (t instanceof HTMLInputElement || t instanceof HTMLSelectElement || (t instanceof HTMLTextAreaElement && !t.matches('.grid-input, .tsv-view-input'))) return
      if (!t.closest('.workbench')) return
      e.preventDefault()
      openContext(t, { x: e.clientX, y: e.clientY })
    }
    window.addEventListener('contextmenu', onContextMenu)
    return () => window.removeEventListener('contextmenu', onContextMenu)
  }, [openContext])

  // ---- 전역 명령
  const tableActive = () => { const p = bench.current?.activePath(); return !!p && isTsvPath(p) }
  useEffect(() => registerCommands([
    // 가져오기는 창 하나 — 키(Ctrl+Shift+O)는 importFolder 에만. importFile 은 같은 창을 "파일 고르기…" 에 포커스를 두고 연다 (DESIGN §44, K4)
    { id: 'importFolder', label: '가져오기… (폴더 · 파일)', run: () => setOverlay({ kind: 'import' }) },
    { id: 'importFile', label: '파일 가져오기… (파일 하나를 원래 자리에서 열기)', run: () => setOverlay({ kind: 'import', pick: 'file' }) },
    { id: 'switchFolder', label: '문서 폴더 바꾸기…', run: () => void switchFolder() },
    { id: 'editRoot', label: '문서 폴더 별칭 · 상세 경로 편집…', run: () => void editRoot(null) },
    { id: 'pinActive', label: '현재 문서 고정 / 해제 (트리 맨 위 "고정" 구역 · 파일 검색 맨 위)', run: () => { const p = bench.current?.activePath(); if (!p) return; const on = togglePinned(layoutId, p); notify(on ? `고정했습니다 — ${p.split('/').pop()}` : `고정을 풀었습니다 — ${p.split('/').pop()}`, { key: 'pin' }) }, enabled: () => !!bench.current?.activePath() },
    { id: 'copyActivePath', label: '현재 문서의 전체 경로 복사', run: () => { const p = bench.current?.activePath(); if (p) copyPathOf(p) }, enabled: () => !!bench.current?.activePath() },
    { id: 'copyRootPath', label: '문서 폴더의 전체 경로 복사', run: () => copyPathOf('') },
    { id: 'installApp', label: '앱으로 설치', run: () => void app.install(), enabled: () => app.canInstall },
    { id: 'checkUpdate', label: '업데이트 확인', run: () => void checkForUpdate(updateNotice), enabled: () => app.canCheck },
    { id: 'applyUpdate', label: '새 버전 지금 적용', run: applyUpdate, enabled: () => app.updateReady },
    { id: 'save', label: '저장', run: () => bench.current?.saveActive() },
    { id: 'saveAll', label: '모두 저장', run: () => void store.saveAll(), enabled: () => store.anyDirty() },
    { id: 'palette', label: '명령 팔레트', run: () => { beforeOverlay.current = document.activeElement; setOverlay({ kind: 'palette' }) } },
    { id: 'contextMenu', label: '맥락 메뉴 — 지금 자리(셀 · 트리 항목 · 커서 · 탭)에서 쓸 수 있는 명령', run: contextMenuHere },
    { id: 'fileSearch', label: '파일 검색', run: (arg) => setOverlay({ kind: 'files', query: typeof arg === 'string' ? arg : undefined }) },
    { id: 'searchContent', label: '전체 검색 — 파일 내용에서 찾기', run: (arg) => setOverlay({ kind: 'search', query: typeof arg === 'string' ? arg : undefined }) },
    { id: 'help', label: '단축키 도움말', run: () => setOverlay({ kind: 'help' }) },
    { id: 'patchNotes', label: '새로운 것 — 패치 노트 (이번 버전에서 바뀐 것)', run: () => setOverlay({ kind: 'notes' }) },
    // Vim 키 충돌 고르기 (DESIGN §71) — Vim 이 켜져 있을 때. 키 없음(드문 동작). 상단 Vim 단추 · 편집기의 맥락 메뉴에도
    { id: 'vimKeyConflicts', label: 'Vim: 키 충돌 고르기 (Ctrl+P · Ctrl+B · Ctrl+V … 를 앱과 Vim 중 어느 쪽이 받을지)', run: openVimKeys, enabled: vimOn },
    { id: 'toggleKeyHints', label: '단축키 안내 창 켜기 / 끄기', run: toggleKeyHints },
    { id: 'toggleTheme', label: '다크 / 라이트 전환', run: toggleTheme },
    { id: 'newFile', label: '새 파일…', run: () => newFile(lastDir.current) },
    { id: 'saveAsTemplate', label: '현재 문서를 템플릿으로 저장…', run: () => void saveAsTemplate(), enabled: () => !!bench.current?.activePath() },
    { id: 'newFolder', label: '새 폴더', run: () => void newFolder(lastDir.current) },
    { id: 'exportDto', label: 'C# DTO 내보내기 — 표의 머리글로 DTO 클래스(.cs) 만들기 · 덮어쓰기', run: () => void exportDto(false), enabled: tableActive },
    { id: 'exportDtoAs', label: 'C# DTO 내보내기 — 경로 · 클래스 이름 바꾸기…', run: () => void exportDto(true), enabled: tableActive },
    { id: 'refreshTree', label: '파일 트리 새로고침', run: () => void refreshTree() },
    { id: 'dismissNotices', label: '알림 모두 닫기', run: dismissAllNotices, enabled: () => noticeList().length > 0 },
  ]), [newFile, saveAsTemplate, newFolder, exportDto, refreshTree, switchFolder, applyUpdate, app, editRoot, copyPathOf, contextMenuHere, openVimKeys, layoutId])

  const closeOverlay = useCallback(() => { setOverlay(null); runCommand('focusEditor') }, [])

  /** 맥락 메뉴를 닫고 포커스를 연 자리로 돌려준다. 그 자리가 없어졌으면 false */
  const restoreContextFocus = useCallback((): boolean => {
    const el = contextOrigin.current
    contextOrigin.current = null
    if (!el || !el.isConnected) return false
    el.focus({ preventScroll: true })
    return document.activeElement === el
  }, [])
  const closeContext = useCallback(() => {
    setOverlay(null)
    if (!restoreContextFocus()) runCommand('focusEditor')
  }, [restoreContextFocus])
  /** 메뉴의 항목 실행 — 포커스를 연 자리로 먼저 돌린 뒤 명령을 돌린다 (명령이 "지금 자리" 를 읽고, 명령이 띄운 대화상자는 닫힐 때 그 자리로 돌아간다) */
  const pickContext = useCallback((id: string) => {
    setOverlay(null)
    restoreContextFocus()
    runCommand(id)
    window.setTimeout(() => {
      if (overlayRef.current) return
      const ae = document.activeElement
      if (!ae || ae === document.body) runCommand('focusEditor')
    }, 80)
  }, [restoreContextFocus])

  // ---- 전역 키 처리. 창(에디터·그리드)이 먼저 처리해 preventDefault 한 키는 건드리지 않는다
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing) return
      // 키보드의 메뉴 키 = Alt+Enter (맥락 메뉴). 이어서 오는 브라우저의 contextmenu 는 위에서 삼킨다
      if (e.key === 'ContextMenu' && !dialogOpen()) {
        e.preventDefault()
        if (overlayRef.current?.kind === 'context') closeContext()
        else if (!overlayRef.current) runCommand('contextMenu')
        return
      }
      const combo = comboFromEvent(e)
      if (!combo) return
      const id = commandByCombo.get(combo)
      if (!id) {
        // 찾기 · 바꾸기 폴백 (DESIGN §45 RP5): 편집기 · 그리드 · 트리가 받지 않은 자리(미리보기 전용 창 · 경로 막대 · 빈 창 · 표 칸 편집 …)의
        // Ctrl+F · Ctrl+H 는 활성 문서의 찾기 · 바꾸기로 보낸다. Ctrl+H 는 보낼 문서가 없어도 삼킨다 — 브라우저의 방문 기록이 열리지 않게
        const fallback = FIND_FALLBACK[combo]
        if (!fallback) return
        const swallow = combo === 'Ctrl+H'
        if (dialogOpen() || overlayRef.current) { if (swallow) e.preventDefault(); return }
        if (fallback.some((cid) => runCommand(cid)) || swallow) e.preventDefault()
        return
      }
      // 앱 대화상자가 떠 있으면 명령을 돌리지 않는다 (뒤에서 저장 · 창 이동이 일어나지 않게).
      // 키는 삼킨다 — 안 그러면 Ctrl+S · Ctrl+P 가 브라우저의 저장 · 인쇄 창을 띄운다
      if (dialogOpen()) { e.preventDefault(); return }
      // 팔레트 · 도움말 · 가져오기 같은 창이 떠 있을 때도 같은 규칙이다 (DESIGN §24.7 X5).
      // 예외는 창을 여닫는 키뿐: 그 창을 연 키를 다시 누르면 닫고, 찾아보는 창끼리는 서로의 키로 넘어간다. Esc 는 창이 직접 받는다
      const ov = overlayRef.current
      if (ov) {
        e.preventDefault()
        if (ov.kind === 'context' && id === 'contextMenu') closeContext()
        else if (id === OVERLAY_COMMAND[ov.kind]) closeOverlay()
        else if (LOOKUP_OVERLAYS.has(ov.kind) && LOOKUP_COMMANDS.has(id)) runCommand(id)
        return
      }
      if (runCommand(id)) e.preventDefault()
    }
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (store.anyDirty()) { e.preventDefault(); e.returnValue = '' }
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('beforeunload', onBeforeUnload)
    }
  }, [closeOverlay, closeContext])

  // 글자를 칠 때마다가 아니라 저장 안 한 문서의 구성이 바뀔 때만 다시 그린다
  const dirtyCount = useDirtyPaths().size
  const watching = backend().watching()
  const primary = backend().rootDetail(null)

  // 창 제목 (DESIGN §33): `● 개요.md — 문서 별칭 — JayDocs`. 활성 문서 · 저장 안 한 문서의 있고 없음 · 별칭이 바뀔 때만 쓴다.
  // 활성 문서는 state 로 두지 않는다 — 탭을 바꿀 때마다 앱 전체가 다시 그려지지 않게
  const activeDocRef = useRef<string | null>(null)
  const titleRef = useRef({ rootLabel: primary.label, dirty: dirtyCount > 0 })
  titleRef.current = { rootLabel: primary.label, dirty: dirtyCount > 0 }
  const writeTitle = useCallback(() => {
    const next = windowTitle({ ...titleRef.current, activePath: activeDocRef.current })
    if (document.title !== next) document.title = next
  }, [])
  const onActiveDocChange = useCallback((path: string | null) => { activeDocRef.current = path; writeTitle() }, [writeTitle])
  useEffect(writeTitle, [writeTitle, primary.label, dirtyCount > 0])
  useEffect(() => () => { document.title = 'JayDocs' }, [])

  const paletteItems = useMemo<PaletteItem[]>(() => {
    // 최근 순 (DESIGN §24.7 X6): 팔레트로 실행한 명령 · 연 파일이 위에 온다. 지금 못 쓰는 명령은 올리지 않고, 없어진 파일은 목록에 없으니 저절로 빠진다
    if (overlay?.kind === 'palette') {
      const ranks = recentRanks(recentCommands())
      return allCommands().map((c) => {
        const disabled = c.enabled ? !c.enabled() : false
        return { id: c.id, label: c.label, hint: c.keys, disabled, recent: disabled ? undefined : ranks.get(c.id) }
      })
    }
    if (overlay?.kind === 'files') {
      // 고정한 문서가 맨 위 (DESIGN §49), 그다음 최근 순
      const ranks = recentRanks(recentFiles(layoutId))
      const pinRanks = recentRanks(pins)
      return allFiles(tree).map((path) => ({ id: path, label: path.split('/').pop() ?? path, hint: path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '', recent: ranks.get(path), pinned: pinRanks.get(path) }))
    }
    return []
  }, [overlay, tree, layoutId, pins])

  // ---- 빠른 열기 확장 · 전체 검색 (ADOPT B1 · B2, DESIGN §47)
  /** 그 문서를 열고 줄 · 셀로. side: 오른쪽 창에 (Ctrl+Enter). 표는 줄 → 행 (TSV 는 파일 한 줄이 한 행) */
  const openAt = useCallback((path: string, side: boolean, line?: LineTarget, lineText?: string) => {
    const table = isTsvPath(path)
    const cell = line ? { r: line.line - 1, c: lineText !== undefined && path.toLowerCase().endsWith('.tsv') ? tsvColumnAt(lineText, line.col ?? 0) : 0 } : undefined
    if (side) {
      if (line) { if (table) requestCell(path, cell!); else requestLine(path, line) }
      bench.current?.openFileSide(path)
    } else if (!line) bench.current?.openFile(path, true)
    else if (table) openPath(path, cell, true)
    else {
      // 지금 문서 안에서 그 줄로 — 뒤로 · 앞으로에 적는다 (다른 문서면 문서가 바뀔 때 적힌다, DESIGN §50)
      if (path === bench.current?.activePath()) noteLineJump(path, line.line)
      openAtLine(path, line)
    }
  }, [])
  /** `#제목` (지금 문서) · `이름:12` 는 목록을 직접 만든다. 그냥 이름이면 null — 팔레트가 거른다 */
  const quickSource = useCallback((query: string): PaletteItem[] | null => {
    const q = parseQuickOpen(query)
    if (q.kind === 'heading') {
      const path = bench.current?.activePath()
      const text = path && fileTypeOf(path)?.kind === 'md' ? store.fileText(path) : null
      if (text === null) return [{ id: HEADING_NONE, label: '지금 문서가 마크다운이 아닙니다 — #제목 은 열린 .md 의 제목으로 갑니다', disabled: true }]
      const hs = headingsOf(text)
      const min = hs.reduce((m, h) => Math.min(m, h.level), 6)
      const items = hs
        .map((h) => ({ h, s: q.text ? matchScore(q.text, h.text) : 0 }))
        .filter((x): x is { h: typeof x.h; s: number } => x.s !== null)
        .sort((a, b) => a.s - b.s || a.h.line - b.h.line)
        .map(({ h }) => ({ id: `#${h.line}`, label: ' '.repeat(h.level - min) + (h.text || '(빈 제목)'), hint: `${h.line}줄` }))
      return items.length ? items : [{ id: HEADING_NONE, label: hs.length ? '맞는 제목이 없습니다' : '제목이 없습니다', disabled: true }]
    }
    if (q.kind === 'line') {
      return allFiles(tree)
        .map((path): { it: PaletteItem; s: number | null } => {
          const label = path.split('/').pop() ?? path
          const dir = path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : ''
          return { it: { id: path, label, hint: `${dir ? dir + ' · ' : ''}${q.line}줄` }, s: matchScore(q.name, label + ' ' + dir) }
        })
        .filter((x): x is { it: PaletteItem; s: number } => x.s !== null)
        .sort((a, b) => a.s - b.s || a.it.label.localeCompare(b.it.label, 'ko'))
        .slice(0, 60)
        .map((x) => x.it)
    }
    return null
  }, [tree])
  const quickFooter = useCallback((query: string): PaletteItem | null => {
    const q = query.trim()
    if (!q || parseQuickOpen(q).kind === 'heading') return null
    return { id: SEARCH_CONTENT, label: `본문에서 ‘${q}’ 찾기`, hint: keysOf('searchContent') }
  }, [])
  const pickQuickOpen = useCallback((id: string, query: string, side: boolean) => {
    if (id === SEARCH_CONTENT) { setOverlay({ kind: 'search', query: query.trim() }); return }
    setOverlay(null)
    if (id.startsWith('#')) {
      const path = bench.current?.activePath()
      if (path) openAt(path, side, { line: Number(id.slice(1)) })
      return
    }
    const q = parseQuickOpen(query)
    openAt(id, side, q.kind === 'line' ? { line: q.line } : undefined)
  }, [openAt])
  const openSearchHit = useCallback((o: SearchOpen) => {
    setOverlay(null)
    openAt(o.path, o.side, o.hit ? { line: o.hit.line, col: o.hit.col, len: o.hit.len } : undefined, o.hit?.text)
  }, [openAt])
  const searchFiles = useMemo(() => allFiles(tree), [tree])
  const activeForSearch = overlay?.kind === 'search' ? bench.current?.activePath() ?? null : null
  const searchFolder = activeForSearch === null ? null : activeForSearch.includes('/') ? activeForSearch.slice(0, activeForSearch.lastIndexOf('/')) : ''

  /** 팔레트에서 명령을 실행한 뒤: 팔레트가 사라지며 포커스가 body 로 빠졌으면 문서 창으로 돌린다.
   *  다른 창을 연 명령(가져오기 · 도움말 …)이나 스스로 포커스를 옮긴 명령(트리로 포커스 …)은 건드리지 않는다. */
  const pickCommand = useCallback((id: string) => {
    setOverlay(null)
    if (runCommand(id)) recordRecentCommand(id)
    window.setTimeout(() => {
      if (overlayRef.current) return
      const ae = document.activeElement
      if (!ae || ae === document.body) runCommand('focusEditor')
    }, 80)
  }, [])

  return (
    <div className="app">
      <header className="topbar">
        <span className="brand">JayDocs</span>
        {/* 명령 막대 — 단추마다 data-command (lib/paneCommands.ts, paneCommands.test) */}
        <button className="root" data-command="switchFolder" title={`문서 폴더 바꾸기${primary.path ? `\n${primary.path}` : ''}`} onClick={() => void switchFolder()}>{root ? primary.label : '…'}</button>
        <span className="spacer" />
        {error && <span className="topbar-error" title={error}>오류: {error}</span>}
        <UpdateButton notify={updateNotice} onApply={applyUpdate} />
        {app.canInstall && <button data-command="installApp" onClick={() => void app.install()} title="시작 메뉴에서 열고 폴더 권한을 유지합니다">앱으로 설치</button>}
        <button data-command="importFolder" onClick={() => setOverlay({ kind: 'import' })} title={tip('가져오기 — 다른 폴더나 파일을 원래 자리에서 열기', 'importFolder')}>📂 가져오기</button>
        <span className={'conn' + (watching ? ' is-on' : '')} title={watching ? '파일 변경 감시 중' : '이 브라우저는 실시간 감시가 없어 몇 초마다 확인합니다'}>●</span>
        {/* 상단의 "저장" · "오른쪽에 분할" 은 뺐다 — 창마다 같은 버튼이 있고(어느 문서인지 분명하다) Ctrl+S · Ctrl+\ · 팔레트로도 된다 (DESIGN §24.7 X10) */}
        <button data-command="palette" onClick={() => setOverlay({ kind: 'palette' })} title={tip('명령 팔레트', 'palette')}>명령</button>
        <button data-command="saveAll" onClick={() => void store.saveAll()} disabled={dirtyCount === 0} title={tip('모두 저장', 'saveAll')}>
          모두 저장{dirtyCount ? ` (${dirtyCount})` : ''}
        </button>
        <button ref={vimButton} data-command="toggleVim" className={'vim-toggle' + (vim ? ' is-on' : '')} aria-pressed={vim} onClick={() => runCommand('toggleVim')} onContextMenu={onVimContextMenu} title={tip(`Vim 모드 ${vim ? '끄기' : '켜기'} — 모든 텍스트 편집기 (그리드 · 표 칸 제외). Alt+Enter 메뉴에도 있다. 이 단추의 오른쪽 클릭 · Alt+Enter: 키 충돌 고르기`, 'toggleVim')}>Vim</button>
        <button data-command="toggleTheme" onClick={toggleTheme} title={tip('다크 / 라이트', 'toggleTheme')}>{theme === 'dark' ? '☀' : '☾'}</button>
        <button data-command="help" onClick={() => setOverlay({ kind: 'help' })} title={tip('단축키', 'help')}>?</button>
      </header>
      <main className="workbench">
        {root && (
          <Workbench
            ref={bench}
            layoutId={layoutId}
            tree={tree}
            onRefresh={() => void refreshTree()}
            onSelectDir={(d) => { lastDir.current = d }}
            onNewFile={(d) => newFile(d)}
            onNewFolder={(d) => void newFolder(d)}
            onRename={(path, isDir) => void rename(path, isDir)}
            onDelete={(path, isDir) => void remove(path, isDir)}
            onDuplicate={(path, isDir) => void duplicate(path, isDir)}
            onRootAction={rootAction}
            onActiveDocChange={onActiveDocChange}
          />
        )}
      </main>
      {root && <KeyHints hidden={!!overlay} />}
      {overlay?.kind === 'palette' && (
        <Palette title="명령 팔레트" placeholder="명령 이름…" items={paletteItems} onClose={closeOverlay} onPick={pickCommand} />
      )}
      {overlay?.kind === 'files' && (
        <Palette title="파일 검색" placeholder="파일 이름…  ·  이름:12 그 줄로  ·  #제목  ·  Ctrl+Enter 오른쪽 창에" items={paletteItems} onClose={closeOverlay} onPick={pickQuickOpen} source={quickSource} footer={quickFooter} initialQuery={overlay.query} />
      )}
      {overlay?.kind === 'search' && (
        <SearchDialog files={searchFiles} folder={searchFolder} initialQuery={overlay.query} onClose={closeOverlay} onOpen={openSearchHit} />
      )}
      {overlay?.kind === 'context' && (
        <Palette title={overlay.title} placeholder="거르기…" items={overlay.items} anchor={overlay.anchor} onClose={closeContext} onPick={pickContext} />
      )}
      {overlay?.kind === 'help' && <HelpDialog onClose={closeOverlay} />}
      {overlay?.kind === 'notes' && <PatchNotesDialog onClose={closeOverlay} />}
      {overlay?.kind === 'vimKeys' && <VimKeysDialog onClose={() => closeVimKeys(overlay.opener)} />}
      {overlay?.kind === 'import' && <ImportDialog initial={overlay.handle} pick={overlay.pick} onClose={closeOverlay} onImported={(m) => void onImported(m)} />}
      {dropOver && <div className="drop-hint">{dropOver === 'tree' ? '놓으면 가져오기 창이 열립니다 — 원래 자리에서 @별칭 으로 엽니다' : '파일 트리에 놓으면 가져옵니다'}</div>}
      {overlay?.kind === 'rootInfo' && (
        <FolderInfoDialog
          title={overlay.copyPath !== undefined
            ? `전체 경로 복사${overlay.root.alias !== null ? ` — ${overlay.root.label}` : ''}`
            : overlay.root.alias === null ? '문서 폴더 정보' : `가져온 ${overlay.root.file ? '파일' : '폴더'} 정보 — ${overlay.root.label}`}
          forCopy={overlay.copyPath !== undefined}
          file={overlay.root.file}
          folder={overlay.root.folder}
          // 경로 복사로 왔으면 경로 칸만 — 별칭은 "별칭 · 상세 경로 편집" 에서
          label={overlay.root.alias === null && overlay.copyPath === undefined ? (overlay.root.label === overlay.root.folder ? '' : overlay.root.label) : undefined}
          path={overlay.root.path ?? ''}
          guess={overlay.guess}
          onClose={closeOverlay}
          onSave={async (label, path) => {
            // 경로 칸만 보였으면 별칭은 그대로 둔다
            const keepLabel = overlay.root.alias === null && overlay.root.label !== overlay.root.folder ? overlay.root.label : ''
            await backend().updateRoot(overlay.root.alias, { label: overlay.copyPath !== undefined ? keepLabel : label, path })
            setOverlay(null)
            // 클릭 직후여야 클립보드에 쓸 수 있다 — 트리를 다시 읽기 전에
            if (overlay.copyPath !== undefined && path) copyPathOf(overlay.copyPath)
            void refreshTree()
          }}
        />
      )}
      {/* 닫으면 창이 스스로 부르던 곳(트리 · 편집기)으로 포커스를 돌려준다 — 이름 입력 대화상자와 같은 규칙 */}
      {overlay?.kind === 'newDoc' && <NewDocDialog dir={overlay.dir} userTemplates={userTemplatePaths(tree)} onCreate={createDoc} onCreateFolder={createFolderFromDialog} onClose={() => setOverlay(null)} />}
    </div>
  )
}
