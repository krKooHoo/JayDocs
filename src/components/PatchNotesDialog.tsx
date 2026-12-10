import { useEffect, useMemo, useRef, useState } from 'react'
import { APP_VERSION } from '../lib/pwa'
import { currentSection, linkNotesToGitHub, loadNotes, sectionMarkdown, splitNotes } from '../lib/patchNotes'
import { DocNote, DocView } from './DocView'

/**
 * 새로운 것 — 패치 노트 창 (DESIGN §67). 팔레트 "새로운 것 — 패치 노트" · 업데이트 뒤 알림의 단추 · 시작 화면의 링크로 연다.
 * 맨 위에 이번 버전 절, 아래에 지난 버전들. Esc 로 닫는다. 글은 번들에 든 PATCHNOTES.md 를 열 때 받는다
 */
export function PatchNotesDialog({ onClose }: { onClose: () => void }) {
  const [md, setMd] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const body = useRef<HTMLDivElement>(null)
  useEffect(() => {
    let alive = true
    loadNotes().then((t) => { if (alive) setMd(t) }, (e: Error) => { if (alive) setError(e.message) })
    return () => { alive = false }
  }, [])
  // 본문에 포커스 — 방향키 · PageDown 으로 바로 넘긴다
  useEffect(() => { body.current?.focus() }, [md, error])

  const sections = useMemo(() => (md ? splitNotes(linkNotesToGitHub(md)) : []), [md])
  const cur = currentSection(sections, APP_VERSION)
  const rest = useMemo(() => sections.slice(1).map(sectionMarkdown).join('\n'), [sections])

  const title = cur ? (cur.matches ? `이번 버전 ${cur.section.title}` : `마지막 노트 ${cur.section.title} (지금 빌드의 노트는 없어요)`) : ''
  return (
    <div className="overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div
        className="help is-notes"
        role="dialog"
        aria-label="새로운 것 — 패치 노트"
        tabIndex={-1}
        onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); onClose() } }}
      >
        <div className="help-head">
          <span>새로운 것</span>
          <span className="muted">{title || `지금 버전 ${APP_VERSION}`} · Esc 로 닫기</span>
          <span className="spacer" />
          <button onClick={onClose}>닫기</button>
        </div>
        <div className="help-body notes-body" ref={body} tabIndex={-1}>
          {error && <DocNote kind="error">패치 노트를 불러오지 못했습니다: {error}</DocNote>}
          {!md && !error && <DocNote>불러오는 중…</DocNote>}
          {cur && <DocView path="PATCHNOTES.md" text={sectionMarkdown(cur.section)} weight="light" className="notes-current" />}
          {rest && (
            <>
              <h2 className="notes-older">지난 버전</h2>
              <DocView path="PATCHNOTES.md" text={rest} weight="light" />
            </>
          )}
          {md && !cur && <DocNote>패치 노트에 버전 절(`## 날짜`)이 없습니다</DocNote>}
        </div>
      </div>
    </div>
  )
}
